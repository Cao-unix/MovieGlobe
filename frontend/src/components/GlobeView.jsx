import { memo, useEffect, useRef, useState } from 'react';
import { mountGlobe } from '../legacy-globe';
import image from '../../../web/assets/earth.webp';

const GlobeView = memo(function GlobeView({ data, selectedMovie, onMovieSelect, posterWidth }) {
  const container = useRef(null);
  const [viewer, setViewer] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let instance;
    import('globe.gl').then(({ default: Globe }) => {
      if (disposed) return;
      instance = mountGlobe({ Globe, container: container.current, image, onSelect: onMovieSelect });
      setViewer(instance);
    }).catch(error => {
      if (!disposed) {
        console.error('Globe initialization failed', error);
        setFailed(true);
      }
    });
    return () => {
      disposed = true;
      instance?.destroy();
    };
  }, [onMovieSelect]);

  useEffect(() => { viewer?.setMovies(data); }, [viewer, data]);
  useEffect(() => { viewer?.select(selectedMovie); }, [viewer, selectedMovie]);
  useEffect(() => { viewer?.setPosterWidth(posterWidth); }, [viewer, posterWidth]);

  return <>
    <div ref={container} style={{ width: '100%', height: '100%' }} />
    {!viewer && <p className="globe-status" role="status">
      {failed ? '3D view unavailable. You can still search the movie list.' : 'Loading globe…'}
    </p>}
  </>;
});

export default GlobeView;
