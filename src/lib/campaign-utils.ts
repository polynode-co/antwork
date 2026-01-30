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
  // Supports both English and Spanish frequency terms
  const freqLower = postingFrequency.toLowerCase()
  let numberOfPosts = 1

  if (
    freqLower.includes('multiple times per day') ||
    freqLower.includes('multiple') ||
    freqLower.includes('varias veces al día') ||
    freqLower.includes('múltiples veces')
  ) {
    // 2 posts per day
    numberOfPosts = totalDays * 2
  } else if (
    freqLower.includes('once per day') ||
    freqLower.includes('daily') ||
    freqLower.includes('una vez al día') ||
    freqLower.includes('diario') ||
    freqLower.includes('diariamente')
  ) {
    // 1 post per day
    numberOfPosts = totalDays
  } else if (
    freqLower.includes('3-5 times per week') ||
    freqLower.includes('3-5') ||
    freqLower.includes('3-5 veces por semana')
  ) {
    // ~4 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 4)
  } else if (
    freqLower.includes('2-3 times per week') ||
    freqLower.includes('2-3') ||
    freqLower.includes('2-3 veces por semana')
  ) {
    // ~2.5 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 2.5)
  } else if (
    freqLower.includes('once per week') ||
    freqLower.includes('weekly') ||
    freqLower.includes('una vez por semana') ||
    freqLower.includes('semanal') ||
    freqLower.includes('semanalmente')
  ) {
    // 1 post per week
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7))
  } else if (
    freqLower.includes('few times per month') ||
    freqLower.includes('monthly') ||
    freqLower.includes('veces al mes') ||
    freqLower.includes('mensual') ||
    freqLower.includes('mensualmente')
  ) {
    // ~3 posts per month
    numberOfPosts = Math.ceil((totalDays / 30) * 3)
  } else if (
    freqLower.includes('bi-weekly') ||
    freqLower.includes('quincenal') ||
    freqLower.includes('cada dos semanas')
  ) {
    // 1 post every 2 weeks
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 14))
  } else if (
    freqLower.includes('varies') ||
    freqLower.includes('varía') ||
    freqLower.includes('variable')
  ) {
    // For "Varies", default to weekly
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7))
  } else {
    // Default: daily (more reasonable for social media campaigns)
    numberOfPosts = totalDays
  }
  
  // Ensure at least 1 post
  return Math.max(1, numberOfPosts)
}























