// Vercel Serverless Function to securely proxy TMDB search requests
// Keeps TMDB_API_KEY hidden on the server (never exposed in index.html)

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const query = (req.query && req.query.q) || '';
    const lang = (req.query && req.query.lang) || 'pt-BR';

    if (!query.trim()) {
      return res.status(200).json({ results: [] });
    }

    const apiKey = process.env.TMDB_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'TMDB_API_KEY not configured in Vercel environment variables.' });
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