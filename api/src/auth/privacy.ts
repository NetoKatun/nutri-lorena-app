const ANONYMIZED_EMAIL = /^deleted\+[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}@deleted\.invalid$/i

export const anonymizedEmailFor = (userId: string) => `deleted+${userId}@deleted.invalid`

export const isAnonymizedEmail = (email: string) => ANONYMIZED_EMAIL.test(email)
