/**
 * Calculate the number of posts that will be generated for a campaign
 * based on start date, end date, and posting frequency.
 * 
 * This matches the logic used in the campaign plan generation API.
 */
export function calculatePostCount(
  startDate: string | Date,
  endDate: string | Date,
  postingFrequency: string
): number {
  if (!startDate || !endDate || !postingFrequency) {
    return 0
  }

  const start = new Date(startDate)
  const end = new Date(endDate)
  
  // Validate dates
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return 0
  }
  
  if (start >= end) {
    return 0
  }
  
  // Calculate total days in campaign
  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  
  // Parse posting frequency to determine number of posts
  const freqLower = postingFrequency.toLowerCase()
  let numberOfPosts = 1
  
  if (freqLower.includes('multiple times per day') || freqLower.includes('multiple')) {
    // 2 posts per day
    numberOfPosts = totalDays * 2
  } else if (freqLower.includes('once per day') || freqLower.includes('daily')) {
    // 1 post per day
    numberOfPosts = totalDays
  } else if (freqLower.includes('3-5 times per week') || freqLower.includes('3-5')) {
    // ~4 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 4)
  } else if (freqLower.includes('2-3 times per week') || freqLower.includes('2-3')) {
    // ~2.5 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 2.5)
  } else if (freqLower.includes('once per week') || freqLower.includes('weekly')) {
    // 1 post per week
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7))
  } else if (freqLower.includes('few times per month') || freqLower.includes('monthly')) {
    // ~3 posts per month
    numberOfPosts = Math.ceil((totalDays / 30) * 3)
  } else if (freqLower.includes('bi-weekly')) {
    // 1 post every 2 weeks
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 14))
  } else if (freqLower.includes('varies')) {
    // For "Varies", default to weekly
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7))
  } else {
    // Default: weekly
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7))
  }
  
  // Ensure at least 1 post
  return Math.max(1, numberOfPosts)
}























