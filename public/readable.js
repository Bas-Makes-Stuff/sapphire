/* Which files of a folder or repository are worth reading for a project. Used by the window when you pick a folder,
   and by the app when it reads a repository from GitHub. */
export const MAX_FILE = 2e6;

const JUNK = /(^|\/)(node_modules|bower_components|vendor|dist|build|out|target|coverage|__pycache__|venv|env|Pods|DerivedData)\//i;
const HIDDEN = /(^|\/)\.(?!github(\/|$)|gitignore$|editorconfig$)[^/]*(\/|$)/;
const LOCKS = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum)$/i;
// Pieces of these files go to the AIs that answer, so anything that looks like a password or key stays out.
const SECRET = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore|kdbx)|id_(rsa|dsa|ecdsa|ed25519).*|credentials(\.\w+)?|secrets?\.(json|ya?ml|toml|txt)|\.npmrc|\.netrc|\.htpasswd)$/i;
const TEXT = /\.(txt|md|mdx|markdown|rst|adoc|org|tex|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|properties|xml|html?|css|scss|sass|less|svg|m?[jt]sx?|c[jt]s|vue|svelte|astro|py|ipynb|rb|php|java|kts?|scala|groovy|gradle|swift|mm?|h|hpp|hh|c|cc|cpp|cs|fs|vb|go|rs|zig|dart|lua|pl|pm|r|jl|ex|exs|erl|hs|clj|lisp|sql|graphql|gql|proto|sh|bash|zsh|fish|ps1|psm1|bat|cmd|tf|hcl|cmake|mk|log|srt|vtt|diff|patch)$/i;
const NAMED = /(^|\/)(README|LICENSE|CHANGELOG|CONTRIBUTING|Makefile|Dockerfile|Gemfile|Rakefile|Procfile|CMakeLists\.txt|\.gitignore|\.editorconfig)$/i;

export const isSecret = (path) => SECRET.test(path);
export const isPdf = (path) => /\.pdf$/i.test(path);
/** One file the user picked by hand. */
export const readable = (path) => (TEXT.test(path) || NAMED.test(path)) && !SECRET.test(path);
/** A file inside a folder, where most of what is there is not worth reading. */
export const worthReading = (path, size = 0) => readable(path) && size <= 4e5 && !JUNK.test(path) && !HIDDEN.test(path) && !LOCKS.test(path) && !/\.min\.(js|css)$/i.test(path);
