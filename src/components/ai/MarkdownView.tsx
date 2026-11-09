import { EditProposalCard } from "@/components/ai/EditProposalCard";
import { proposalFromBlock } from "@/lib/ai/edits";
import { parseInline, parseMarkdown } from "@/lib/ai/markdown";

/** Inline emphasis and `code` spans. Every fragment is rendered as text nodes. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((token, index) => {
        if (token.kind === "code") return <code key={index}>{token.value}</code>;
        if (token.kind === "bold") return <strong key={index}>{token.value}</strong>;
        if (token.kind === "italic") return <em key={index}>{token.value}</em>;
        return <span key={index}>{token.value}</span>;
      })}
    </>
  );
}

/**
 * Assistant transcript view. Blocks are structural React elements, so model
 * output can never inject markup, and no sanitiser or extra dependency is
 * needed to display a reply.
 *
 * ``live`` is set while a reply is still streaming: edit blocks are shown as
 * plain code then, because half a file must never become an applicable edit.
 */
export function MarkdownView({ source, live = false }: { source: string; live?: boolean }) {
  const blocks = parseMarkdown(source);

  return (
    <div className="ai-md">
      {blocks.map((block, index) => {
        if (block.kind === "code") {
          const proposal = live
            ? null
            : proposalFromBlock({ language: block.language, code: block.code }, index);
          if (proposal) {
            return (
              <EditProposalCard
                key={`${proposal.id}-${proposal.content.length}`}
                proposal={proposal}
              />
            );
          }
          return (
            <pre key={index} className="ai-md__code">
              <code>{block.code}</code>
            </pre>
          );
        }

        switch (block.kind) {
          case "heading":
            return block.level <= 2 ? (
              <h3 key={index} className="ai-md__heading">
                <Inline text={block.text} />
              </h3>
            ) : (
              <h4 key={index} className="ai-md__subheading">
                <Inline text={block.text} />
              </h4>
            );
          case "list": {
            const items = block.items.map((item, itemIndex) => (
              <li key={itemIndex}>
                <Inline text={item} />
              </li>
            ));
            return block.ordered ? (
              <ol key={index} className="ai-md__list">
                {items}
              </ol>
            ) : (
              <ul key={index} className="ai-md__list">
                {items}
              </ul>
            );
          }
          case "quote":
            return (
              <blockquote key={index} className="ai-md__quote">
                <Inline text={block.text} />
              </blockquote>
            );
          default:
            return (
              <p key={index} className="ai-md__paragraph">
                <Inline text={block.text} />
              </p>
            );
        }
      })}
    </div>
  );
}
