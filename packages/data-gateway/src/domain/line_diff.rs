//! The lines that changed between two texts, as a unified diff shows them (orig: `domain/admin/lineDiff.ts`): what the
//! preview of a command that writes the `lambdaORM.yaml` (pull, introspect, incorporate) shows.

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DiffLine {
    /// " ", "+" or "-"
    pub op: &'static str,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffHunk {
    /// 1-based, in the old and the new text
    pub old_start: usize,
    pub new_start: usize,
    pub lines: Vec<DiffLine>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LineDiff {
    pub added: usize,
    pub removed: usize,
    pub hunks: Vec<DiffHunk>,
}

/// Above this many lines changed in the middle, the middle is shown as removed and added (no LCS)
const MAX_MIDDLE: usize = 4000;

fn line(op: &'static str, text: &str) -> DiffLine {
    DiffLine {
        op,
        text: text.to_owned(),
    }
}

/// Every line of both texts in order: kept, removed or added. The common start and end are skipped; the middle is
/// compared with an LCS (a change of a schema is usually small, the schema large).
fn diff_ops(a: &[&str], b: &[&str]) -> Vec<DiffLine> {
    let mut start = 0;
    while start < a.len() && start < b.len() && a[start] == b[start] {
        start += 1;
    }
    let (mut end_a, mut end_b) = (a.len(), b.len());
    while end_a > start && end_b > start && a[end_a - 1] == b[end_b - 1] {
        end_a -= 1;
        end_b -= 1;
    }
    let (mid_a, mid_b) = (&a[start..end_a], &b[start..end_b]);
    let mut ops: Vec<DiffLine> = a[..start].iter().map(|t| line(" ", t)).collect();
    if mid_a.len() > MAX_MIDDLE || mid_b.len() > MAX_MIDDLE || mid_a.len() * mid_b.len() > MAX_MIDDLE * MAX_MIDDLE / 4 {
        ops.extend(mid_a.iter().map(|t| line("-", t)));
        ops.extend(mid_b.iter().map(|t| line("+", t)));
    } else {
        // lcs[i][j]: the longest common lines of mid_a[i..] and mid_b[j..]
        let width = mid_b.len() + 1;
        let mut lcs = vec![0u32; (mid_a.len() + 1) * width];
        for i in (0..mid_a.len()).rev() {
            for j in (0..mid_b.len()).rev() {
                lcs[i * width + j] = if mid_a[i] == mid_b[j] {
                    lcs[(i + 1) * width + j + 1] + 1
                } else {
                    lcs[(i + 1) * width + j].max(lcs[i * width + j + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < mid_a.len() || j < mid_b.len() {
            // what goes out before what comes in
            if i < mid_a.len() && j < mid_b.len() && mid_a[i] == mid_b[j] {
                ops.push(line(" ", mid_a[i]));
                i += 1;
                j += 1;
            } else if i < mid_a.len() && (j == mid_b.len() || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
                ops.push(line("-", mid_a[i]));
                i += 1;
            } else {
                ops.push(line("+", mid_b[j]));
                j += 1;
            }
        }
    }
    ops.extend(a[end_a..].iter().map(|t| line(" ", t)));
    ops
}

/// The lines that changed between two texts, with `context` lines around each change
pub fn line_diff(before: &str, after: &str, context: usize) -> LineDiff {
    let a: Vec<&str> = before.split('\n').collect();
    let b: Vec<&str> = after.split('\n').collect();
    let all = diff_ops(&a, &b);
    // each hunk: its start and the index of its last change
    let mut hunks: Vec<(DiffHunk, usize)> = Vec::new();
    let (mut old_line, mut new_line) = (1, 1);
    for (k, l) in all.iter().enumerate() {
        if l.op != " " {
            match hunks.last_mut() {
                Some((hunk, last)) if k - *last <= 2 * context => {
                    hunk.lines.extend(all[*last + 1..=k].iter().cloned());
                    *last = k;
                }
                _ => {
                    let before = &all[k.saturating_sub(context)..k];
                    hunks.push((
                        DiffHunk {
                            old_start: old_line - before.iter().filter(|l| l.op != "+").count(),
                            new_start: new_line - before.iter().filter(|l| l.op != "-").count(),
                            lines: all[k.saturating_sub(context)..=k].to_vec(),
                        },
                        k,
                    ));
                }
            }
        }
        if l.op != "+" {
            old_line += 1;
        }
        if l.op != "-" {
            new_line += 1;
        }
    }
    let hunks = hunks
        .into_iter()
        .map(|(mut hunk, last)| {
            hunk.lines.extend(
                all[last + 1..]
                    .iter()
                    .take(context)
                    .take_while(|l| l.op == " ")
                    .cloned(),
            );
            hunk
        })
        .collect();
    LineDiff {
        added: all.iter().filter(|l| l.op == "+").count(),
        removed: all.iter().filter(|l| l.op == "-").count(),
        hunks,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hunks_with_their_context() {
        let before = "a\nb\nc\nd\ne\nf\ng\nh\ni\nj";
        let after = "a\nB\nc\nd\ne\nf\ng\nh\ni\nj\nk";
        let diff = line_diff(before, after, 1);
        assert_eq!((diff.added, diff.removed), (2, 1));
        assert_eq!(diff.hunks.len(), 2);
        assert_eq!((diff.hunks[0].old_start, diff.hunks[0].new_start), (1, 1));
        let ops: String = diff.hunks[0]
            .lines
            .iter()
            .map(|l| format!("{}{}", l.op, l.text))
            .collect::<Vec<_>>()
            .join(",");
        assert_eq!(ops, " a,-b,+B, c");
        assert_eq!((diff.hunks[1].old_start, diff.hunks[1].new_start), (10, 10));
        assert!(line_diff("x\ny", "x\ny", 3).hunks.is_empty());
    }
}
