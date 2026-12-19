import { defineFunction } from '@aws-amplify/backend'

export const publicGalleryFunction = defineFunction({
  name: 'public-gallery',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 1024,
})
