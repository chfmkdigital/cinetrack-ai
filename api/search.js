// Vercel Serverless Function to securely proxy TMDB search requests
// Keeps TMDB_API_KEY hidden on the server (never exposed in index.html)

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const query = (req.query && req.query.q) || '';
    const tvId = (req.query && req.query.tvId) || '';
    const lang = (req.query && req.query.lang) || 'pt-BR';

    const apiKey = process.env.TMDB_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'TMDB_API_KEY not configured in Vercel environment variables.' });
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
                title: { pt: `Episódio ${idx + 1}`, en: `Episode ${idx + 1}` },
                watched: false
              }))
            };
          }
        })
      );

      return res.status(200).json({ seasons });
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
        rating: item.vote_average ? Number(item.vote_average.toFixed(1)) : 0,
        overview: item.overview || '',
        posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : ''
      }));

    return res.status(200).json({ results });
  } catch (err) {
    return res.status(500).json({ error: 'Internal server error.', details: err.message });
  }
};