package support;

import jakarta.persistence.*;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** With the names of entities of the schema, so the mapping is what fails. Mappings the provider doesn't have: each one is a unit of its own, whose factory says why it is not created */
public final class Rejected {
	private Rejected() {
	}

	@Entity(name = "Device")
	@Inheritance(strategy = InheritanceType.TABLE_PER_CLASS)
	public static class Shape {
		@Id
		public Long id;
	}

	@Entity
	public static class Circle extends Shape {
		public int radius;
	}

	@Entity(name = "Purchase")
	public static class Playlist {
		@Id
		public Long id;
		@ManyToMany
		@OrderColumn(name = "PLACE")
		public List<Song> songs = new ArrayList<>();
	}

	@Entity(name = "Tag")
	public static class Song {
		@Id
		public Long id;
	}

	@Entity(name = "Album")
	public static class Stock {
		@Id
		public Long id;
		@OneToMany
		@MapKeyJoinColumn(name = "SONG_ID")
		public Map<Song, Song> songs = new HashMap<>();
	}

	@Entity(name = "Team")
	public static class Labels {
		@Id
		public Long id;
		@ElementCollection
		@MapKeyColumn(name = "LANG")
		public Map<String, String> texts = new HashMap<>();
	}

	@Embeddable
	public static class Link {
		@ManyToOne
		public Song song;
	}

	@Entity(name = "Courier")
	public static class Holder {
		@Id
		public Long id;
		@Embedded
		public Link link;
	}
}
