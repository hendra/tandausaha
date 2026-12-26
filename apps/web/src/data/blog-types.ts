export type BlogBlock =
  | { type: "p"; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "callout"; title: string; text: string };

export type BlogSection = {
  id: string;
  heading: string;
  blocks: BlogBlock[];
};

export type BlogFaq = {
  q: string;
  a: string;
};

export type BlogPost = {
  slug: string;
  title: string;
  metaTitle: string;
  description: string;
  image: string;
  imageAlt: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  category: "Profil Bisnis" | "Katalog Digital" | "Invoice & Keuangan" | "Promosi & Kepercayaan";
  publishedAt: string;
  updatedAt: string;
  readingMinutes: number;
  quickAnswer: string;
  sections: BlogSection[];
  faqs: BlogFaq[];
  relatedSlugs: string[];
};
