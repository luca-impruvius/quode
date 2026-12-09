import type { Topic } from '../api/topics';

export interface TopicRow extends Topic {
  depth: number;
  /** "Languages › Java". */
  path: string;
  /** "Languages" for "Languages › Java"; empty for a top-level topic. */
  parentPath: string;
  /** The topic's ancestors, nearest first. */
  ancestors: string[];
}

/** Depth, path and ancestors for every topic; the API sends the tree in display order. */
export function topicRows(topics: Topic[]): TopicRow[] {
  const byId = new Map<string, TopicRow>();
  return topics.map((topic) => {
    const parent = topic.parentId === null ? undefined : byId.get(topic.parentId);
    const row: TopicRow = {
      ...topic,
      depth: parent ? parent.depth + 1 : 0,
      path: parent ? `${parent.path} › ${topic.name}` : topic.name,
      parentPath: parent?.path ?? '',
      ancestors: parent ? [parent.id, ...parent.ancestors] : [],
    };
    byId.set(topic.id, row);
    return row;
  });
}

/**
 * Ticks `id`, or unticks it. A chosen topic brings its sub-topics along (the quiz includes them),
 * so the choice keeps only the top-most topics: ticking a parent drops its chosen descendants.
 */
export function toggleTopic(rows: TopicRow[], chosen: string[], id: string): string[] {
  if (chosen.includes(id)) {
    return chosen.filter((c) => c !== id);
  }
  const under = new Set(rows.filter((row) => row.ancestors.includes(id)).map((row) => row.id));
  return [...chosen.filter((c) => !under.has(c)), id];
}
