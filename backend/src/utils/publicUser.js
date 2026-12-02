export function publicUser(user) {
  const { passwordHash, tokenVersion, ...safeUser } = user
  return safeUser
}
