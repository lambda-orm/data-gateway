package tpch;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Table(name = "lineitem")
@IdClass(LineItemId.class)
public class LineItem {
	@Id
	@Column(name = "l_orderkey")
	public Long orderKey;
	@ManyToOne(fetch = FetchType.LAZY)
	@JoinColumn(name = "l_orderkey", insertable = false, updatable = false)
	public Order order;
	@Id
	@Column(name = "l_linenumber")
	public Integer lineNumber;
	@Column(name = "l_partkey")
	public Integer partKey;
	@Column(name = "l_suppkey")
	public Integer suppKey;
	@Column(name = "l_quantity")
	public BigDecimal quantity;
	@Column(name = "l_extendedprice")
	public BigDecimal extendedPrice;
	@Column(name = "l_discount")
	public BigDecimal discount;
	@Column(name = "l_tax")
	public BigDecimal tax;
	@Column(name = "l_returnflag")
	public String returnFlag;
	@Column(name = "l_linestatus")
	public String lineStatus;
	@Column(name = "l_shipdate")
	public LocalDate shipDate;
	@Column(name = "l_commitdate")
	public LocalDate commitDate;
	@Column(name = "l_receiptdate")
	public LocalDate receiptDate;
	@Column(name = "l_shipinstruct")
	public String shipInstruct;
	@Column(name = "l_shipmode")
	public String shipMode;
	@Column(name = "l_comment")
	public String comment;
}
