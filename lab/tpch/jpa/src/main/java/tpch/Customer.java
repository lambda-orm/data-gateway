package tpch;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.math.BigDecimal;

@Entity
@Table(name = "customer")
public class Customer {
	@Id
	@Column(name = "c_custkey")
	public Integer custKey;
	@Column(name = "c_name")
	public String name;
	@Column(name = "c_address")
	public String address;
	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "c_nationkey")
	public Nation nation;
	@Column(name = "c_phone")
	public String phone;
	@Column(name = "c_acctbal")
	public BigDecimal acctBal;
	@Column(name = "c_mktsegment")
	public String mktSegment;
	@Column(name = "c_comment")
	public String comment;

	/** @return its name: by a method, which reads a lazy proxy of Hibernate (its fields are not loaded) */
	public String getName() {
		return name;
	}
}
