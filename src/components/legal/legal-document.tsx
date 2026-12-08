import * as React from "react";
import { Link } from "@/i18n/navigation";
import type { LegalBlock } from "@/i18n/legal-content";

/**
 * Minimal inline renderer for the legal copy: `[label](href)` becomes a link,
 * everything else is plain text. Internal paths use the locale-aware Link so a
 * Spanish reader stays on /es; mailto links open the mail client; external
 * links open in a new tab. The copy is authored by us, never user-supplied, so
 * this deliberately stays smaller than a Markdown parser.
 */
function Inline({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  // A fresh expression per render: a shared global regex would mutate module
  // state (and React's lint rules reject that).
  const linkRe = /\[([^\]]+)\]\(([^)]+)\)/g;

  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(text)) !== null) {
    const index = match.index;
    if (index > lastIndex) nodes.push(text.slice(lastIndex, index));
    const [, label, href] = match;
    const className =
      "font-medium text-primary underline underline-offset-4 hover:text-primary/80";

    if (href.startsWith("/")) {
      nodes.push(
        <Link key={`${index}-${href}`} href={href} className={className}>
          {label}
        </Link>
      );
    } else if (href.startsWith("mailto:")) {
      nodes.push(
        <a key={`${index}-${href}`} href={href} className={className}>
          {label}
        </a>
      );
    } else {
      nodes.push(
        <a
          key={`${index}-${href}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={className}
        >
          {label}
        </a>
      );
    }
    lastIndex = index + match[0].length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return <>{nodes}</>;
}

export function LegalDocument({
  intro,
  blocks,
}: {
  intro: string;
  blocks: LegalBlock[];
}) {
  return (
    <div className="prose prose-sm mt-8 max-w-none text-[15px] leading-relaxed">
      <p>{intro}</p>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "h2":
            return (
              <h2
                key={index}
                id={block.id}
                className="scroll-mt-24 text-xl font-semibold tracking-tight"
              >
                {block.text}
              </h2>
            );
          case "h3":
            return (
              <h3 key={index} className="text-base font-semibold">
                {block.text}
              </h3>
            );
          case "ul":
            return (
              <ul key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inline text={item} />
                  </li>
                ))}
              </ul>
            );
          case "table":
            return (
              <div key={index} className="my-5 overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {block.head.map((cell) => (
                        <th
                          key={cell}
                          scope="col"
                          className="border-b px-3 py-2 text-left font-semibold"
                        >
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} className="border-b last:border-0">
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className="px-3 py-2 align-top">
                            <Inline text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "p":
          default:
            return (
              <p key={index}>
                <Inline text={block.text} />
              </p>
            );
        }
      })}
    </div>
  );
}
