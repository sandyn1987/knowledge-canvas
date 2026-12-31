import { memo } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { desktop } from '../persistence/session';

function webUrl(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export const CardMarkdown = memo(function CardMarkdown({ body }: { body: string }) {
  return <div className="markdown">
    <Markdown remarkPlugins={[gfm]} skipHtml urlTransform={url => webUrl(url) ?? ''}
      components={{
        img: ({ alt }) => alt ? <span>{alt}</span> : null,
        a: ({ href, children }) => {
          const url = href && webUrl(href);
          if (!url) return <span>{children}</span>;
          const repository = desktop;
          return <a className="nodrag" href={url} target="_blank" rel="noreferrer noopener"
            onClick={repository ? event => {
              event.preventDefault();
              event.stopPropagation();
              void repository.openLink(url).catch(() => window.alert('外部ブラウザーでリンクを開けませんでした。'));
            } : undefined}>{children}</a>;
        },
      }}>{body}</Markdown>
  </div>;
});
