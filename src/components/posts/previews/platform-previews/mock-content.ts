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
  title?: string // Professional title for LinkedIn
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
  youtube: {
    text: "Ultimate Guide to Getting Started | Complete Tutorial for Beginners",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
  },
  pinterest: {
    text: "Creative inspiration for your next project ✨ Save this for later!",
    imageUrl: "https://images.unsplash.com/photo-1499750310107-5fef28a66643?w=500&h=700&fit=crop"
  },
  bluesky: {
    text: "Shipped the thing I said I'd ship. Writing up what broke along the way next 🦋",
  },
  discord: {
    text: "New build is live 🎉 Changelog and download links are in the thread below.",
  },
  mastodon: {
    text: 'Shipped the thing I said I would ship. Writing up what broke along the way next. #buildinpublic',
  },
  telegram: {
    text: "New this week: scheduled posts now land in the channel at the minute you pick. Full notes below.",
  },
  slack: {
    text: "Shipped: the export button now keeps your filters. Thanks to everyone who asked for it in here.",
  },
  google_business: {
    text: "Open late every Friday this month. Drop by after work, the kitchen runs until 11pm.",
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
    username: 'Sarah Chen',
    time: '2h',
    text: 'Excited to share that I just completed my AWS Solutions Architect certification! 🎉\n\nThe journey wasn\'t easy, but consistency and dedication paid off.\n\n#AWS #CloudComputing #CareerGrowth',
    title: 'Senior Software Engineer at Microsoft',
    imageUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800&h=600&fit=crop'
  },
  {
    username: 'Michael Torres',
    time: '5h',
    text: 'Leadership isn\'t about being in charge. It\'s about taking care of those in your charge.\n\nThis week, I had the privilege of mentoring 3 junior developers. Watching them grow is incredibly rewarding.\n\nWho has been your most impactful mentor?',
    title: 'Engineering Manager at Google'
  },
  {
    username: 'Emma Lindqvist',
    time: '1d',
    text: 'Just wrapped up an amazing product launch! 🚀\n\nKey takeaways:\n• Listen to customer feedback early\n• Iterate quickly\n• Celebrate small wins\n\nProud of this incredible team!',
    title: 'Product Director at Stripe',
    imageUrl: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=800&h=600&fit=crop'
  },
  {
    username: 'David Kim',
    time: '3h',
    text: 'The best investment you can make is in yourself.\n\nI spent the last 6 months learning about AI/ML and it has completely transformed how I approach problem-solving.\n\nNever stop learning! 📚',
    title: 'Data Scientist at Netflix'
  },
  {
    username: 'Rachel Adams',
    time: '8h',
    text: 'Thrilled to announce that our startup just closed a $10M Series A! 🎉\n\nThis wouldn\'t have been possible without our amazing team and early believers.\n\nOnward and upward! #StartupLife #Fundraising',
    title: 'Co-founder & CEO at TechFlow',
    imageUrl: 'https://images.unsplash.com/photo-1559136555-9303baea8ebd?w=800&h=600&fit=crop'
  },
  {
    username: 'James Liu',
    time: '12h',
    text: 'Hot take: Remote work isn\'t going away.\n\nCompanies that embrace flexibility will attract the best talent. The future of work is hybrid.\n\nWhat\'s your preferred work setup?',
    title: 'HR Director at Shopify'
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
    case 'youtube':
      return MOCK_CONTENT.youtube
    case 'pinterest':
      return MOCK_CONTENT.pinterest
    case 'bluesky':
      return MOCK_CONTENT.bluesky
    case 'discord':
      return MOCK_CONTENT.discord
    case 'mastodon':
      return MOCK_CONTENT.mastodon
    case 'telegram':
      return MOCK_CONTENT.telegram
    case 'google_business':
      return MOCK_CONTENT.google_business
    case 'slack':
      return MOCK_CONTENT.slack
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

