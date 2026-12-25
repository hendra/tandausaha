import { BLOG_POSTS_PART_1 } from "./blog-posts-1";
import { BLOG_POSTS_PART_2 } from "./blog-posts-2";

export type { BlogBlock, BlogFaq, BlogPost, BlogSection } from "./blog-types";

export const BLOG_POSTS = [...BLOG_POSTS_PART_1, ...BLOG_POSTS_PART_2]
  .reverse()
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

export function getBlogPostBySlug(slug: string) {
  return BLOG_POSTS.find((p) => p.slug === slug);
}
