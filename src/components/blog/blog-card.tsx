import Link from 'next/link';
import Image from 'next/image';
import { BlogPost } from '@/lib/blog';

export function BlogCard({ post, locale = 'en' }: { post: BlogPost; locale?: string }) {
  return (
    <Link 
      href={`/${locale}/blog/${post.slug}`}
      className="group block bg-[#2a2a2a] border border-palette-cream/10 rounded-2xl overflow-hidden hover:shadow-xl hover:border-palette-cream/20 transition-all duration-300"
    >
      {post.image && (
        <div className="relative h-48 w-full overflow-hidden">
          <Image
            src={post.image}
            alt={post.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
          />
        </div>
      )}
      
      <div className="p-6">
        {/* Tags */}
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {post.tags.slice(0, 2).map(tag => (
              <span
                key={tag}
                className="text-xs font-medium px-2 py-1 bg-palette-orange/10 text-palette-orange rounded"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
        
        {/* Title */}
        <h3 className="text-2xl font-bold text-palette-cream mb-2 group-hover:text-palette-orange transition-colors">
          {post.title}
        </h3>
        
        {/* Description */}
        <p className="text-palette-cream/70 mb-4 line-clamp-2">
          {post.description}
        </p>
        
        {/* Meta */}
        <div className="flex items-center justify-between text-sm text-palette-cream/60">
          <span>{new Date(post.date).toLocaleDateString('en-US', { 
            year: 'numeric', 
            month: 'long', 
            day: 'numeric' 
          })}</span>
          <span>{post.readingTime}</span>
        </div>
      </div>
    </Link>
  );
}

