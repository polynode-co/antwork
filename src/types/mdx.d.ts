declare module '*.mdx' {
  import { MDXProps } from 'mdx/types';
  export default function MDXContent(props: MDXProps): JSX.Element;
  export const metadata: {
    title: string;
    description: string;
    date: string;
    author: string;
    tags: string[];
    image?: string;
    published: boolean;
  };
}

