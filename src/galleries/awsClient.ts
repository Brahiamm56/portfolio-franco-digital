import { Amplify } from 'aws-amplify'
import { generateClient } from 'aws-amplify/data'
import type { Schema } from '../../amplify/data/resource'

type AmplifyOutputs = {
  auth?: { user_pool_id?: string; user_pool_client_id?: string }
  data?: { url?: string; api_key?: string }
  storage?: { bucket_name?: string; aws_region?: string }
}

const outputModules = import.meta.glob('../../amplify_outputs.json', { eager: true }) as Record<
  string,
  { default?: AmplifyOutputs } & AmplifyOutputs
>
const rawOutputs = outputModules['../../amplify_outputs.json']
const outputs = (rawOutputs?.default ?? rawOutputs ?? {}) as Parameters<typeof Amplify.configure>[0]
const configuredOutputs = outputs as AmplifyOutputs

export let isAwsConfigured = false

export function configureAws() {
  const configured = Boolean(
    configuredOutputs.auth?.user_pool_id
      && configuredOutputs.auth.user_pool_client_id
      && configuredOutputs.data?.url
      && configuredOutputs.storage?.bucket_name,
  )

  if (!configured) return false

  Amplify.configure(outputs)
  isAwsConfigured = true
  return true
}

export const dataClient = generateClient<Schema>()
