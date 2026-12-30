// The only files that may ever be in git: this project is public. It is a list of
// what is allowed, so anything new or renamed counts as private until it is added here.
// Keep .gitignore in step.
const PUBLIC = [
  /^(README\.md|\.gitignore|docs\/index\.html)$/,
  /^\.githooks\//,
  /^dev\/(src|scripts)\//,
  /^dev\/docs\/(collecting|deal-criteria)\.md$/,
  /^dev\/(dealers|config\.example|package|package-lock|tsconfig)\.json$/,
];
// Never, wherever they are.
const SECRET = /(^|\/)(\.env[^/]*|config\.local\.json|\.DS_Store|logs\/.*|node_modules\/.*|[^/]*\.(pem|key))$/i;

export const isPublicPath = (path: string): boolean => PUBLIC.some((re) => re.test(path)) && !SECRET.test(path);
