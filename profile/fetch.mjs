// Reads public GitHub numbers for the profile cards and saves them to profile/data/github.json.
// Needs GITHUB_TOKEN. Without one it says so and exits cleanly, and the cards fall back to sample data.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set: skipping the fetch. The cards will use sample data.');
  process.exit(0);
}

// Which kind of token this is (never the token itself), to explain the numbers in the log.
const kind = token.startsWith('ghp_') ? 'classic' : token.startsWith('github_pat_') ? 'fine-grained' : token.startsWith('ghs_') ? 'built-in Actions' : 'other';
const scopes = (await fetch('https://api.github.com/user', { headers: { Authorization: `bearer ${token}`, 'User-Agent': 'profile-cards' } })).headers.get('x-oauth-scopes');
console.log(`Token: ${kind}${scopes != null ? `, scopes: ${scopes || '(none)'}` : ''}`);

const query = `
query ($login: String!, $after: String) {
  viewer { login }
  rateLimit { limit }
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100, after: $after) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        stargazerCount
        languages(first: 12, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
  }
}`;

async function gql(variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(body.errors || body)}`);
  return { ...body.data.user, viewer: body.data.viewer?.login, rateLimit: body.data.rateLimit?.limit };
}

let after = null;
let first = null;
const repos = [];
do {
  const user = await gql({ login: config.username, after });
  first ??= user;
  repos.push(...user.repositories.nodes);
  after = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
} while (after);

const languages = {};
for (const repo of repos) {
  for (const { size, node } of repo.languages.edges) {
    languages[node.name] ??= { size: 0, color: node.color || '#8b949e' };
    languages[node.name].size += size;
  }
}

const c = first.contributionsCollection;
const days = c.contributionCalendar.weeks.flatMap((w) => w.contributionDays);

const data = {
  fetchedAt: new Date().toISOString(),
  commits: c.totalCommitContributions + c.restrictedContributionsCount,
  pullRequests: c.totalPullRequestContributions,
  issues: c.totalIssueContributions,
  stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
  repos: first.repositories.totalCount,
  followers: first.followers.totalCount,
  totalContributions: c.contributionCalendar.totalContributions,
  days,
  languages,
};

await mkdir(join(here, 'data'), { recursive: true });
await writeFile(join(here, 'data', 'github.json'), JSON.stringify(data, null, 2));
console.log(`Read as: ${first.viewer} (rate limit ${first.rateLimit}/h); private contributions hidden from this token: ${c.restrictedContributionsCount}`);
console.log(`Saved: ${data.totalContributions} contributions, ${data.repos} public repos, ${Object.keys(languages).length} languages.`);
