import { FORM_CONSTANTS } from './form-constants'

export const validatePostContent = (content: string): string | null => {
  if (!content.trim()) {
    return 'Post content is required'
  }
  if (content.length > FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT) {
    return `Post content must be less than ${FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT} characters`
  }
  return null
}

export const validateTeamName = (name: string): string | null => {
  if (!name.trim()) {
    return 'Team name is required'
  }
  if (name.length > FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME) {
    return `Team name must be less than ${FORM_CONSTANTS.MAX_LENGTHS.TEAM_NAME} characters`
  }
  return null
}

export const validateProjectName = (name: string): string | null => {
  if (!name.trim()) {
    return 'Project name is required'
  }
  if (name.length > FORM_CONSTANTS.MAX_LENGTHS.PROJECT_NAME) {
    return `Project name must be less than ${FORM_CONSTANTS.MAX_LENGTHS.PROJECT_NAME} characters`
  }
  return null
}

export const validateCampaignName = (name: string): string | null => {
  if (!name.trim()) {
    return 'Campaign name is required'
  }
  if (name.length > FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME) {
    return `Campaign name must be less than ${FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME} characters`
  }
  return null
}

export const validateDescription = (description: string): string | null => {
  if (description && description.length > FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION) {
    return `Description must be less than ${FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION} characters`
  }
  return null
}

export const validateHashtags = (hashtags: string): string | null => {
  if (hashtags && hashtags.length > FORM_CONSTANTS.MAX_LENGTHS.HASHTAGS) {
    return `Hashtags must be less than ${FORM_CONSTANTS.MAX_LENGTHS.HASHTAGS} characters`
  }
  return null
}

export const validateRequiredField = (value: string, fieldName: string): string | null => {
  if (!value.trim()) {
    return `${fieldName} is required`
  }
  return null
}

