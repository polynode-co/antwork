/**
 * Mock content for platform previews when no content is provided
 */

export interface MockFeedPost {
  username: string
  time: string
  text: string
  imageUrl?: string
  videoUrl?: string
  location?: string
  audio?: string
}

export const MOCK_CONTENT = {
  instagram: {
    text: "Check out this amazing view! 🌅 Nothing beats a beautiful sunset. #sunset #nature #photography",
    imageUrl: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=500&h=500&fit=crop"
  },
  x: {
    text: "Just shipped a new feature! 🚀 Excited to see what you all think about it. Let me know your feedback!",
  },
  linkedin: {
    text: "Excited to share some insights from our latest project! Here are 3 key takeaways:\n\n1. Communication is everything\n2. Small wins lead to big results\n3. Never stop learning\n\nWhat's been your biggest lesson this week? 💡",
  },
  facebook: {
    text: "Had an amazing day with the team! 🎉 Grateful for these moments and the incredible people I get to work with every day.",
    imageUrl: "https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=500&h=500&fit=crop"
  },
  threads: {
    text: "Sometimes the best ideas come when you least expect them ✨\n\nWhat's inspiring you today?",
  },
  reddit: {
    title: "Just wanted to share something cool I discovered today",
    body: "I've been working on this project for a while and finally got it working! It's been quite a journey but totally worth it.\n\nHas anyone else tried something similar?",
  },
  youtube: {
    text: "Ultimate Guide to Getting Started | Complete Tutorial for Beginners",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
  },
  pinterest: {
    text: "Creative inspiration for your next project ✨ Save this for later!",
    imageUrl: "https://images.unsplash.com/photo-1499750310107-5fef28a66643?w=500&h=700&fit=crop"
  },
  tiktok: {
    text: "the finale of this trend=me 😊 #foryou #foryoupage",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
  },
  generic: {
    text: "Sharing some thoughts and updates with everyone! Looking forward to your feedback and comments. 💬",
  }
} as const

// Array of multiple mock posts for feed simulation
export const MOCK_FEED_POSTS: MockFeedPost[] = [
  { 
    username: 'parametric.architecture', 
    time: '1 day ago', 
    text: '🏛️ Layers of history stack like a quiet timeline in the heart of Fatih... more',
    imageUrl: 'https://images.unsplash.com/photo-1499750310107-5fef28a66643?w=800&h=600&fit=crop',
    location: 'Istanbul, Turkey'
  },
  { 
    username: 'example_user', 
    time: '22 hours ago', 
    text: 'tessssst',
    imageUrl: 'https://images.unsplash.com/photo-1574158622682-e40e69881006?w=800&h=600&fit=crop'
  },
  { 
    username: 'art_dailydose', 
    time: '8 September', 
    text: 'Ghost Pitir is an anonymous Italian artist, originally from Brescia in Lombardy, who... more',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    audio: 'Gibran Alcocer · Idea 10'
  },
  { 
    username: 'travel_diaries', 
    time: '35m', 
    text: 'Missing these sunset views from last summer 🌅 Can\'t wait for the next adventure!',
    imageUrl: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800&h=600&fit=crop'
  },
  { 
    username: 'fitness_journey', 
    time: '47m', 
    text: 'Week 8 of training complete! Progress might be slow but it\'s still progress 💪',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4'
  },
  { 
    username: 'coffee_enthusiast', 
    time: '1h', 
    text: 'That first sip of morning coffee hits different ☕️ What\'s your go-to order?',
    imageUrl: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=800&h=600&fit=crop'
  },
  { 
    username: 'bookworm_reads', 
    time: '2h', 
    text: 'Just finished the most incredible book. Can\'t stop thinking about it! 📚'
  },
  { 
    username: 'foodie_adventures', 
    time: '3h', 
    text: 'Tried making homemade pasta for the first time. It was a messy but delicious experience! 🍝',
    imageUrl: 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?w=800&h=600&fit=crop'
  },
  { 
    username: 'music_vibes', 
    time: '4h', 
    text: 'This song has been on repeat all day. Sometimes you just find that perfect track 🎵',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4'
  },
  { 
    username: 'art_studio', 
    time: '5h', 
    text: 'Working on a new piece. The creative process is chaotic but so rewarding 🎨',
    imageUrl: 'https://images.unsplash.com/photo-1460661419201-fd4cecdf8a8b?w=800&h=600&fit=crop'
  },
  { 
    username: 'nature_walks', 
    time: '6h', 
    text: 'Early morning hikes are the best way to start the day. The peace is unmatched 🏞️',
    imageUrl: 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?w=800&h=600&fit=crop'
  },
  { 
    username: 'coding_life', 
    time: '7h', 
    text: 'Finally solved that bug that\'s been haunting me for days. The satisfaction is real! 💻'
  },
]

export function getMockContent(platform: string) {
  switch (platform) {
    case 'instagram':
      return MOCK_CONTENT.instagram
    case 'x':
      return MOCK_CONTENT.x
    case 'linkedin':
      return MOCK_CONTENT.linkedin
    case 'facebook':
      return MOCK_CONTENT.facebook
    case 'threads':
      return MOCK_CONTENT.threads
    case 'reddit':
      return MOCK_CONTENT.reddit
    case 'youtube':
      return MOCK_CONTENT.youtube
    case 'pinterest':
      return MOCK_CONTENT.pinterest
    case 'tiktok':
      return MOCK_CONTENT.tiktok
    default:
      return MOCK_CONTENT.generic
  }
}

// Generate avatar color based on username
export function getAvatarColor(username: string) {
  const colors = [
    'from-blue-500 to-purple-600',
    'from-pink-500 to-rose-600',
    'from-green-500 to-emerald-600',
    'from-orange-500 to-red-600',
    'from-cyan-500 to-blue-600',
    'from-violet-500 to-purple-600',
    'from-amber-500 to-orange-600',
    'from-teal-500 to-cyan-600',
  ]
  const index = username.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) % colors.length
  return colors[index]
}

