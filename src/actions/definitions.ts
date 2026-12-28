/**
 * Built-in actions that work on any site without custom code. They only move
 * the visitor around: none of them submits, buys or deletes anything.
 *
 * The names start with "pilot_" so they can't collide with a site's own tools.
 */

import type { ToolDefinition } from '../tools/types';

export const GO_TO_PAGE = 'pilot_go_to_page';
export const SCROLL_TO_SECTION = 'pilot_scroll_to_section';
export const HIGHLIGHT = 'pilot_highlight';

export const builtInTools: ToolDefinition[] = [
  {
    name: GO_TO_PAGE,
    description:
      'Take the visitor to another page of this site. Use it when they ask to see or go to something on another page. To land on a part of that page, pass section too instead of calling another tool.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path of the page on this site, such as "/pricing". Only use paths you know exist.' },
        section: { type: 'string', description: 'Optional id or heading text of the section to scroll to on that page' },
      },
      required: ['path'],
    },
  },
  {
    name: SCROLL_TO_SECTION,
    description: 'Scroll the page the visitor is on to a section. Use it to show the part of the page that answers their question.',
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'string', description: 'The id of the section, or the text of its heading' },
      },
      required: ['section'],
    },
  },
  {
    name: HIGHLIGHT,
    description:
      'Scroll to one element on the page the visitor is on and outline it for a few seconds, to point at it. It does not click it.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'The id of the element, or its visible text, such as the label of a button' },
      },
      required: ['target'],
    },
  },
];

const NAMES = new Set(builtInTools.map((tool) => tool.name));

export function isBuiltInAction(name: string): boolean {
  return NAMES.has(name);
}

/** What the chat says when a built-in action ran and the model added no words */
export function describeBuiltInAction(name: string, args: Record<string, unknown>): string | null {
  const text = (value: unknown) => (typeof value === 'string' && value ? ` **${value}**` : '');
  if (name === GO_TO_PAGE) return `Opened${text(args.path) || ' the page'}`;
  if (name === SCROLL_TO_SECTION) return `Scrolled to${text(args.section) || ' the section'}`;
  if (name === HIGHLIGHT) return `Highlighted${text(args.target) || ' it'}`;
  return null;
}
