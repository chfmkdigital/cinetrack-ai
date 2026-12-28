// Vercel Serverless Function to securely proxy TMDB search requests
// Keeps TMDB_API_KEY hidden on the server (never exposed in index.html)

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const query = (req.query && req.query.q) || '';
    const tvId = (req.query && req.query.tvId) || '';
    const detailsId = (req.query && req.query.detailsId) || '';
    const mediaType = (req.query && req.query.mediaType) || 'tv';
    const lang = (req.query && req.query.lang) || 'pt-BR';

    const apiKey = process.env.TMDB_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'TMDB_API_KEY not configured in Vercel environment variables.' });
    }

    // Fetch rich details (synopsis, creator/director, main cast) for preview modal before adding
    if (detailsId) {
      const endpoint = mediaType === 'movie' ? 'movie' : 'tv';
      const dUrl = `https://api.themoviedb.org/3/${endpoint}/${encodeURIComponent(detailsId)}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&append_to_response=credits`;
      const dRes = await fetch(dUrl);
      if (!dRes.ok) {
        return res.status(dRes.status).json({ error: 'Failed to fetch details from TMDB.' });
      }
      const d = await dRes.json();
      const cast = (d.credits && Array.isArray(d.credits.cast))
        ? d.credits.cast.slice(0, 8).map((c) => ({
            name: c.name,
            character: c.character || '',
            photoUrl: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : ''
          }))
        : [];
      let creators = [];
      if (endpoint === 'tv' && Array.isArray(d.created_by)) {
        creators = d.created_by.map((c) => c.name);
      } else if (endpoint === 'movie' && d.credits && Array.isArray(d.credits.crew)) {
        creators = d.credits.crew.filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 3);
      }
      return res.status(200).json({
        details: {
          id: `tmdb-${endpoint}-${d.id}`,
          tmdbId: d.id,
          type: endpoint === 'movie' ? 'movie' : 'series',
          title: d.title || d.name || 'Sem título',
          year: (d.release_date || d.first_air_date || '').slice(0, 4) || '—',
          rating: d.vote_average ? Number(d.vote_average.toFixed(1)) : 0,
          overview: d.overview || '',
          posterUrl: d.poster_path ? `https://image.tmdb.org/t/p/w342${d.poster_path}` : '',
          genres: Array.isArray(d.genres) ? d.genres.map((g) => g.name).slice(0, 3) : [],
          seasonsCount: endpoint === 'tv' ? (d.number_of_seasons || 0) : 0,
          episodesCount: endpoint === 'tv' ? (d.number_of_episodes || 0) : 0,
          runtime: endpoint === 'movie' ? (d.runtime || 0) : 0,
          creators,
          cast
        }
      });
    }

    // Fetch real seasons and episodes for a specific TV series
    if (tvId) {
      const tvUrl = `https://api.themoviedb.org/3/tv/${encodeURIComponent(tvId)}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}`;
      const tvRes = await fetch(tvUrl);
      if (!tvRes.ok) {
        return res.status(tvRes.status).json({ error: 'Failed to fetch TV details from TMDB.' });
      }
      const tvData = await tvRes.json();
      const validSeasons = (tvData.seasons || []).filter((s) => s.season_number > 0 && s.episode_count > 0);

      const seasons = await Promise.all(
        validSeasons.map(async (s) => {
          try {
            const sUrl = `https://api.themoviedb.org/3/tv/${encodeURIComponent(tvId)}/season/${s.season_number}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}`;
            const sRes = await fetch(sUrl);
            if (!sRes.ok) throw new Error('Season fetch failed');
            const sData = await sRes.json();
            const episodes = (sData.episodes || []).map((ep) => ({
              num: ep.episode_number,
              airDate: ep.air_date || '',
              title: {
                pt: ep.name || `Episódio ${ep.episode_number}`,
                en: ep.name || `Episode ${ep.episode_number}`
              },
              watched: false
            }));
            return { number: s.season_number, episodes };
          } catch (e) {
            return {
              number: s.season_number,
              episodes: Array.from({ length: s.episode_count }, (_, idx) => ({
                num: idx + 1,
                airDate: '',
                title: { pt: `Episódio ${idx + 1}`, en: `Episode ${idx + 1}` },
                watched: false
              }))
            };
          }
        })
      );

      const nextEp = tvData.next_episode_to_air
        ? {
            airDate: tvData.next_episode_to_air.air_date || '',
            seasonNumber: tvData.next_episode_to_air.season_number || 0,
            episodeNumber: tvData.next_episode_to_air.episode_number || 0,
            name: tvData.next_episode_to_air.name || ''
          }
        : null;

      return res.status(200).json({ seasons, nextEpisode: nextEp });
    }

    if (!query.trim()) {
      return res.status(200).json({ results: [] });
    }

    const url = `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&include_adult=false&query=${encodeURIComponent(query)}`;
    const response = await fetch(url);
    if (!response.ok) {
      return res.status(response.status).json({ error: 'Failed to fetch from TMDB.' });
    }

    const data = await response.json();
    const results = (data.results || [])
      .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
      .slice(0, 12)
      .map((item) => ({
        id: `tmdb-${item.media_type}-${item.id}`,
        tmdbId: item.id,
        type: item.media_type === 'movie' ? 'movie' : 'series',
        title: item.title || item.name || 'Sem título',
        year: (item.release_date || item.first_air_date || '').slice(0, 4) || '—',
        releaseDate: item.release_date || item.first_air_date || '',
        rating: item.vote_average ? Number(item.vote_average.toFixed(1)) : 0,
        overview: item.overview || '',
        posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : ''
      }));

    return res.status(200).json({ results });
  } catch (err) {
    return res.status(500).json({ error: 'Internal server error.', details: err.message });
  }
};