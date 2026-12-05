import assert from 'node:assert/strict';

export const aiAgents = ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'GPTBot', 'ClaudeBot', 'Google-Extended'];
const exclusions = ['/admin', '/logowanie', '/api/', '/.netlify/'];

// Validate this site's deliberately simple policy, not arbitrary REP patterns.
// Specific groups must carry their own exclusions: '*' is a fallback, not inheritance.
export function verifyRobots(text) {
  assert(!/<(?:!doctype|html)/i.test(text), 'robots.txt must not be an HTML fallback');
  const groups = [];
  const sitemaps = [];
  let group;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const separator = line.indexOf(':');
    assert(separator > 0, `Invalid robots directive: ${line}`);
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === 'user-agent') {
      if (!group || group.rules.length || group.signals.length) {
        group = { agents: [], rules: [], signals: [] };
        groups.push(group);
      }
      group.agents.push(value.toLowerCase());
    } else if (field === 'allow' || field === 'disallow') {
      assert(group, `Rule without User-agent: ${line}`);
      group.rules.push(`${field}: ${value}`);
    } else if (field === 'content-signal') {
      assert(group, 'Content-Signal without User-agent');
      const signals = value.split(',').map(signal => signal.trim());
      for (const signal of signals) {
        assert.match(signal, /^(ai-train|search|ai-input)=(yes|no)$/, `Invalid Content-Signal: ${signal}`);
      }
      group.signals.push(...signals);
    } else if (field === 'sitemap') {
      sitemaps.push(value);
    } else {
      assert.fail(`Unreviewed robots directive: ${field}`);
    }
  }
  assert.deepEqual(sitemaps, ['https://sellnexo.pl/sitemap.xml']);
  for (const agent of ['*', ...aiAgents]) {
    const blockedRoutes = agent === '*' ? ['/api/', '/.netlify/'] : exclusions;
    const expected = ['allow: /', ...blockedRoutes.map(route => `disallow: ${route}`)].sort();
    const matched = groups.filter(entry => entry.agents.includes(agent.toLowerCase()));
    assert.equal(matched.length, 1, `Expected one explicit group for ${agent}`);
    assert.deepEqual([...matched[0].signals].sort(), ['ai-input=yes', 'ai-train=yes', 'search=yes'], `${agent}: Content-Signal must match the declared usage policy`);
    assert.deepEqual([...matched[0].rules].sort(), expected, `${agent}: public access and private exclusions must match policy`);
  }
  assert.deepEqual(groups.flatMap(entry => entry.agents).sort(), ['*', ...aiAgents.map(agent => agent.toLowerCase())].sort(), 'Unexpected or duplicate bot group; review policy');
}
