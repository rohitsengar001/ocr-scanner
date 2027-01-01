/** The part of markdown-it that is used here. */
interface MarkdownToken {
  type: string;
  children: MarkdownToken[] | null;
  attrGet(name: string): string | null;
  attrSet(name: string, value: string): void;
}

interface MarkdownRenderer {
  core: {
    ruler: { push(name: string, rule: (state: { tokens: MarkdownToken[] }) => void): void };
  };
}

/** Pages for maintainers, which are read on GitHub. */
export const GITHUB_ONLY = ['architecture.md', 'publishing.md'];

/** Returns the address on GitHub for files that are not part of the site. */
export function toSiteLink(link: string, repository: string): string {
  const files = `${repository}/blob/main`;
  if (link.startsWith('../')) return `${files}/${link.slice(3)}`;
  return GITHUB_ONLY.includes(link.split('#')[0] ?? '') ? `${files}/docs/${link}` : link;
}

/** Lets the same Markdown files work on GitHub and on the site. */
export function linkToGitHub(markdown: MarkdownRenderer, repository: string): void {
  markdown.core.ruler.push('link_to_github', ({ tokens }) => {
    for (const token of tokens.flatMap(({ children }) => children ?? [])) {
      const link = token.type === 'link_open' ? token.attrGet('href') : null;
      if (link !== null) token.attrSet('href', toSiteLink(link, repository));
    }
  });
}
