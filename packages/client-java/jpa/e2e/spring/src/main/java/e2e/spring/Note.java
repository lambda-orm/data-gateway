package e2e.spring;

import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import java.time.LocalDateTime;
import org.springframework.data.annotation.CreatedBy;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/** A note: audited by Spring Data (@EnableJpaAuditing), of a country or none */
@Entity(name = "Notes")
@EntityListeners(AuditingEntityListener.class)
public class Note {
	@Id
	@GeneratedValue
	public Long id;
	public String title;
	@ManyToOne
	public Country country;
	@CreatedDate
	public LocalDateTime createdAt;
	@LastModifiedDate
	public LocalDateTime modifiedAt;
	@CreatedBy
	public String createdBy;

	public Note() {
	}

	public Note(String title, Country country) {
		this.title = title;
		this.country = country;
	}

	public String getTitle() {
		return title;
	}
}
