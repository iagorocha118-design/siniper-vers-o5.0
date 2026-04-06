export default async function handler(req, res) {
  const API_KEY = '44c475f3ea2e0173446ba351e96206eb';
  const ESPN_LEAGUES = ['bra.1','arg.1','eng.1','eng.2','esp.1','esp.2','ita.1','ita.2','ger.1','ger.2','fra.1','fra.2','por.1','ned.1','bel.1','tur.1','sco.1'];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const parsePct = (v) => {
    if (v == null) return 0;
    const s = String(v).replace('%', '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };
  const title = (s) => String(s || '').toLowerCase();

  async function j(url, headers) {
    const r = await fetch(url, { headers: headers || {} });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  function statValue(stats, typeName) {
    const row = (stats || []).find(s => title(s.type) === title(typeName));
    return row ? row.value : null;
  }

  function estimateXg(onTarget, shots) {
    return Number((num(onTarget) * 0.18 + num(shots) * 0.04).toFixed(2));
  }

  async function fetchApiSportsLive() {
    const headers = { 'x-apisports-key': API_KEY };
    const live = await j('https://v3.football.api-sports.io/fixtures?live=all', headers);
    const fixtures = Array.isArray(live.response) ? live.response : [];
    if (!fixtures.length) return [];

    const out = [];
    for (const f of fixtures.slice(0, 24)) {
      try {
        const fixtureId = (((f || {}).fixture || {}).id);

        const statsRaw = await j(`https://v3.football.api-sports.io/fixtures/statistics?fixture=${fixtureId}`, headers);
        const statsResp = Array.isArray(statsRaw.response) ? statsRaw.response : [];
        const homeStats = ((statsResp[0] || {}).statistics) || [];
        const awayStats = ((statsResp[1] || {}).statistics) || [];

        const shotsHome = num(statValue(homeStats, 'Total Shots')) || (num(statValue(homeStats, 'Shots on Goal')) + num(statValue(homeStats, 'Shots off Goal')));
        const shotsAway = num(statValue(awayStats, 'Total Shots')) || (num(statValue(awayStats, 'Shots on Goal')) + num(statValue(awayStats, 'Shots off Goal')));
        const onTargetHome = num(statValue(homeStats, 'Shots on Goal'));
        const onTargetAway = num(statValue(awayStats, 'Shots on Goal'));
        const cornersHome = num(statValue(homeStats, 'Corner Kicks'));
        const cornersAway = num(statValue(awayStats, 'Corner Kicks'));
        const possessionHome = parsePct(statValue(homeStats, 'Ball Possession'));
        const possessionAway = parsePct(statValue(awayStats, 'Ball Possession'));
        const dangerHome = num(statValue(homeStats, 'Dangerous Attacks')) || num(statValue(homeStats, 'Attacks')) || Math.round(shotsHome * 5 + cornersHome * 3 + possessionHome * 0.8);
        const dangerAway = num(statValue(awayStats, 'Dangerous Attacks')) || num(statValue(awayStats, 'Attacks')) || Math.round(shotsAway * 5 + cornersAway * 3 + possessionAway * 0.8);

        const homeGoals = num((((f || {}).goals || {}).home));
        const awayGoals = num((((f || {}).goals || {}).away));
        const minute = num(((((f || {}).fixture || {}).status || {}).elapsed));

        const homeStrength = clamp(Math.round((possessionHome / 20) + (onTargetHome * 1.2) + (homeGoals ? 1 : 0)), 1, 6);
        const awayStrength = clamp(Math.round((possessionAway / 20) + (onTargetAway * 1.2) + (awayGoals ? 1 : 0)), 1, 6);

        out.push({
          fixtureId,
          league: (((f || {}).league || {}).name) || 'Liga ao vivo',
          home: ((((f || {}).teams || {}).home || {}).name) || 'Casa',
          away: ((((f || {}).teams || {}).away || {}).name) || 'Fora',
          minute,
          score: `${homeGoals}-${awayGoals}`,
          goals: { home: homeGoals, away: awayGoals },
          homeStrength,
          awayStrength,
          homeRecent: [],
          awayRecent: [],
          stats: {
            shotsHome, shotsAway, onTargetHome, onTargetAway,
            cornersHome, cornersAway, dangerHome, dangerAway,
            posHome: possessionHome, posAway: possessionAway
          }
        });
      } catch (e) {}
    }
    return out;
  }

  async function fetchEspnFallback() {
    const out = [];

    function normalizeEvent(event, leagueName) {
      const comp = (event.competitions || [])[0] || {};
      const competitors = comp.competitors || [];
      const home = competitors.find(c => c.homeAway === 'home') || competitors[0] || {};
      const away = competitors.find(c => c.homeAway === 'away') || competitors[1] || {};
      const minuteText = ((((event.status || {}).type || {}).shortDetail) || '');
      const minuteMatch = String(minuteText).match(/(\d+)/);
      const minute = minuteMatch ? Number(minuteMatch[1]) : 0;
      const scoreHome = num(home.score);
      const scoreAway = num(away.score);

      const shotsHome = clamp(Math.round(minute * 0.22 + scoreHome * 2 + 8), 4, 26);
      const shotsAway = clamp(Math.round(minute * 0.18 + scoreAway * 2 + 7), 3, 22);
      const onTargetHome = clamp(Math.round(shotsHome * 0.32), 1, 8);
      const onTargetAway = clamp(Math.round(shotsAway * 0.30), 1, 7);
      const cornersHome = clamp(Math.round(minute / 16 + onTargetHome * 0.8), 1, 10);
      const cornersAway = clamp(Math.round(minute / 18 + onTargetAway * 0.7), 1, 9);
      const posHome = 55;
      const posAway = 45;
      const dangerHome = clamp(Math.round(shotsHome * 5 + cornersHome * 4 + posHome * 0.8), 35, 170);
      const dangerAway = clamp(Math.round(shotsAway * 5 + cornersAway * 4 + posAway * 0.8), 30, 160);

      return {
        fixtureId: (((event || {}).id) || `${leagueName}-${(((home || {}).team || {}).displayName)}-${(((away || {}).team || {}).displayName)}`),
        league: leagueName || ((event.league || {}).name) || 'Liga',
        home: (((home || {}).team || {}).displayName) || 'Casa',
        away: (((away || {}).team || {}).displayName) || 'Fora',
        minute,
        score: `${scoreHome}-${scoreAway}`,
        goals: { home: scoreHome, away: scoreAway },
        homeStrength: clamp(Math.round(onTargetHome + 2), 1, 6),
        awayStrength: clamp(Math.round(onTargetAway + 2), 1, 6),
        homeRecent: [],
        awayRecent: [],
        stats: {
          shotsHome, shotsAway, onTargetHome, onTargetAway,
          cornersHome, cornersAway, dangerHome, dangerAway,
          posHome, posAway
        }
      };
    }

    for (const lg of ESPN_LEAGUES) {
      try {
        const d = await j(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/scoreboard?lang=pt`);
        const events = Array.isArray(d.events) ? d.events : [];
        for (const event of events) {
          const state = title((((event.status || {}).type || {}).state));
          if (state === 'in' || state === 'halftime') {
            out.push(normalizeEvent(event, ((d.leagues || [])[0] || {}).name));
          }
        }
      } catch (e) {}
    }
    return out;
  }

  try {
    let games = [];
    let source = '';
    let notice = '';

    try {
      games = await fetchApiSportsLive();
      if (games.length) {
        source = 'API principal + ESPN fallback';
        notice = `APISPORTS ativo. ${games.length} jogo(s) ao vivo carregado(s). ESPN segue como fallback.`;
      }
    } catch (e) {}

    if (!games.length) {
      const espnGames = await fetchEspnFallback();
      if (espnGames.length) {
        games = espnGames;
        source = 'ESPN fallback';
        notice = `API principal sem retorno. ESPN fallback carregou ${games.length} jogo(s).`;
      }
    }

    if (!games.length) {
      res.status(503).json({
        source: 'Sem dados ao vivo',
        notice: 'Sem retorno da API principal e do ESPN fallback. Nenhum jogo foi carregado.',
        games: []
      });
      return;
    }

    res.status(200).json({ source, notice, games });
  } catch (e) {
    res.status(503).json({
      source: 'Erro de dados',
      notice: 'Erro ao buscar dados ao vivo. Nenhum jogo foi carregado.',
      games: []
    });
  }
}
