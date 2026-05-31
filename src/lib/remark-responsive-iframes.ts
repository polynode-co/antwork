import { visit, SKIP } from 'unist-util-visit';
import type { Node, Parent } from 'unist';

interface MdxJsxAttribute {
  type: 'mdxJsxAttribute';
  name: string;
  value: unknown;
}

interface MdxJsxFlowElement extends Node {
  type: 'mdxJsxFlowElement';
  name: string | null;
  attributes: MdxJsxAttribute[];
  children: Node[];
}

/**
 * Wrap literal `<iframe>` embeds (YouTube etc.) from MDX content in a 16:9
 * responsive container so they scale to the column width on mobile instead of
 * overflowing at their declared 560×315 dimensions.
 *
 * Why a remark plugin and not an `mdxComponents.iframe` override: MDX compiles
 * literal lowercase JSX/HTML elements straight to the intrinsic element, so the
 * `components` map is bypassed for raw `<iframe>` (it only catches markdown-
 * derived nodes like `##`). We have to rewrite the AST node itself.
 */
export function remarkResponsiveIframes() {
  return (tree: Node) => {
    visit(tree, 'mdxJsxFlowElement', (node: MdxJsxFlowElement, index: number | undefined, parent: Parent | undefined) => {
      if (node.name !== 'iframe' || !parent || index == null) return;

      // Drop the hardcoded width/height; the wrapper + w-full/h-full size it.
      node.attributes = (node.attributes || []).filter(
        (a) => !(a.type === 'mdxJsxAttribute' && (a.name === 'width' || a.name === 'height'))
      );
      node.attributes.push({
        type: 'mdxJsxAttribute',
        name: 'className',
        value: 'absolute inset-0 w-full h-full',
      });

      parent.children[index] = {
        type: 'mdxJsxFlowElement',
        name: 'div',
        attributes: [
          {
            type: 'mdxJsxAttribute',
            name: 'className',
            value: 'relative w-full aspect-video my-8 border border-[#E5E2DC] bg-[#1A1A1A] rounded-[10px] overflow-hidden',
          },
        ],
        children: [node],
      } as MdxJsxFlowElement;

      // Don't descend into the wrapper we just created (would re-process the iframe).
      return [SKIP, index + 1];
    });
  };
}
