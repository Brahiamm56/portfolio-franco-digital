import { fetchAuthSession, getCurrentUser, signIn, signOut } from 'aws-amplify/auth'

export async function isAdminSession() {
  try {
    await getCurrentUser()
    const session = await fetchAuthSession()
    const groups = session.tokens?.idToken?.payload['cognito:groups']
    return Array.isArray(groups) && groups.some((group) => group === 'admins')
  } catch {
    return false
  }
}

export async function signInAdmin(email: string, password: string) {
  const result = await signIn({ username: email.trim(), password })
  if (result.nextStep.signInStep !== 'DONE') {
    throw new Error('La cuenta necesita completar un paso adicional de verificación.')
  }
  if (!(await isAdminSession())) {
    await signOut()
    throw new Error('La cuenta no pertenece al grupo de administradores.')
  }
}

export { signOut }
