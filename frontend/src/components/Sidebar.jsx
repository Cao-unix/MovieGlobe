import { memo, useMemo, useState } from 'react';
import { Search, MapPin } from 'lucide-react';
import { coverUrl, indexMovies } from '../legacy-globe';

const batch = 32;
const MovieRow = memo(function MovieRow({ movie, active, onMovieSelect }) {
  return (
    <button type="button"
      className={`movie-card ${active ? 'active' : ''}`}
      onClick={() => onMovieSelect(movie)}
    >
      <img
        src={coverUrl(movie)}
        loading="lazy" decoding="async" referrerPolicy="no-referrer"
        alt={movie.title}
        className="movie-cover"
        onError={(e) => { e.target.style.display = 'none' }}
      />
      <div className="movie-info">
        <div className="movie-title">{movie.title}</div>
        <div className="movie-meta">
          <span>{movie.year || 'N/A'}</span>
          {movie.douban_rating && (
            <span className="rating-badge">豆瓣 ★ {movie.douban_rating}</span>
          )}
          {movie.imdb_rating && (
            <span className="rating-badge">IMDb ★ {movie.imdb_rating}</span>
          )}
        </div>
        <div className="movie-meta" style={{ marginTop: '0.3rem', color: 'var(--accent)' }}>
          <MapPin size={12} />
          <span style={{ fontSize: '0.75rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {movie.location_name}
          </span>
        </div>
      </div>
    </button>
  );
});

const Sidebar = memo(function Sidebar({ movies, selectedMovie, onMovieSelect }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [limit, setLimit] = useState(batch);
  const search = useMemo(() => indexMovies(movies), [movies]);
  const results = useMemo(() => search(searchTerm), [search, searchTerm]);

  return (
    <div className="sidebar glass-panel">
      <div className="sidebar-header">
        <h2>My Movie Globe ({results.length})</h2>
        <div style={{ position: 'relative' }}>
          <Search
            size={18}
            style={{
              position: 'absolute',
              left: '10px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-secondary)'
            }}
          />
          <input
            type="text"
            className="search-input"
            placeholder="Search movie or city..."
            value={searchTerm}
            aria-label="Search title, city or year"
            onChange={(e) => { setSearchTerm(e.target.value); setLimit(batch); }}
            style={{ paddingLeft: '2.5rem' }}
          />
        </div>
      </div>

      <div className="movie-list" key={searchTerm}>
        {results.slice(0, limit).map((movie, index) => (
          <MovieRow key={index} movie={movie} active={movie === selectedMovie} onMovieSelect={onMovieSelect} />
        ))}
        {limit < results.length && (
          <button className="more-movies" onClick={() => setLimit(limit + batch)}>
            Show more ({results.length - limit} left)
          </button>
        )}
        {!results.length && <p>No movies found.</p>}
      </div>
    </div>
  );
});

export default Sidebar;
