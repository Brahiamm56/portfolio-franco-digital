import { defineStorage } from '@aws-amplify/backend'
import { publicGalleryFunction } from '../functions/public-gallery/resource'

export const galleryAssets = defineStorage({
  name: 'galleryAssets',
  isDefault: true,
  access: (allow) => ({
    'galleries/*': [
      allow.groups(['admins']).to(['read', 'write', 'delete']),
      allow.resource(publicGalleryFunction).to(['read', 'delete']),
    ],
  }),
})
