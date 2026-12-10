---
"@lambdaorm/ui": patch
---

ResultViewer: the tree draws the children of a node only while it is open, 100 at a time (a result of nested includes
was hundreds of thousands of elements in the page, redrawn while streaming), and a "clear" button lets go of the
result. The workbench lets go of the previous result when a run starts and has clearResults().
