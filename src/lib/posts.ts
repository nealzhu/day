import { getCollection, type CollectionEntry } from 'astro:content';
import type { Category } from './content-model';

export type Post = CollectionEntry<'posts'>;
export const postPath = (slug: string) => `/posts/${slug}/`;
export const categoryPath = (category: Category) => `/categories/${category}/`;

export async function publishedPosts() {
  const posts = await getCollection('posts', ({ data }) => data.status === 'published');
  return posts.sort((a, b) => b.data.publishedAt.localeCompare(a.data.publishedAt) || a.id.localeCompare(b.id));
}

type Cover = { src: string; alt: string; width?: number; height?: number };

export function firstImage(post: Post): Cover | null {
  const metadata = post.rendered?.metadata?.frontmatter as { firstImage?: Cover } | undefined;
  return metadata?.firstImage ?? null;
}
