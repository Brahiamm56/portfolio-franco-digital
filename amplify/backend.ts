import { defineBackend } from '@aws-amplify/backend'
import { auth } from './auth/resource'
import { data } from './data/resource'
import { publicGalleryFunction } from './functions/public-gallery/resource'
import { galleryAssets } from './storage/resource'

defineBackend({
  auth,
  data,
  publicGalleryFunction,
  galleryAssets,
})
