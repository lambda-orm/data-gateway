package tpch;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "nation")
public class Nation {
	@Id
	@Column(name = "n_nationkey")
	public Integer nationKey;
	@Column(name = "n_name")
	public String name;
	@Column(name = "n_regionkey")
	public Integer regionKey;
	@Column(name = "n_comment")
	public String comment;
}
