import { a, defineData, type ClientSchema } from '@aws-amplify/backend'
import { publicGalleryFunction } from '../functions/public-gallery/resource'

const schema = a.schema({
  GalleryStatus: a.enum(['draft', 'published']),

  PhotoGallery: a.model({
    title: a.string().required(),
    clientName: a.string().required(),
    eventDate: a.string(),
    status: a.ref('GalleryStatus').required(),
    shareToken: a.string().required(),
    clientSelectedPhotoIds: a.string().array().required(),
    coverPhotoId: a.id(),
    photos: a.hasMany('GalleryPhoto', 'galleryId'),
  }).authorization((allow) => [
    allow.groups(['admins']),
  ]),

  GalleryPhoto: a.model({
    galleryId: a.id().required(),
    gallery: a.belongsTo('PhotoGallery', 'galleryId'),
    originalFilename: a.string().required(),
    storagePath: a.string().required(),
    thumbPath: a.string(),
    priceArs: a.integer().required(),
    hasWatermark: a.boolean().required(),
    allowDownload: a.boolean().required(),
  }).authorization((allow) => [
    allow.groups(['admins']),
  ]),

  PublicGalleryPhoto: a.customType({
    id: a.id().required(),
    filename: a.string().required(),
    priceArs: a.integer().required(),
    url: a.string().required(),
    thumbUrl: a.string(),
    hasWatermark: a.boolean().required(),
    allowDownload: a.boolean().required(),
  }),

  PublicPhotoGallery: a.customType({
    id: a.id().required(),
    title: a.string().required(),
    clientName: a.string().required(),
    eventDate: a.string(),
    clientSelectedPhotoIds: a.string().array().required(),
    coverPhotoId: a.id(),
    photos: a.ref('PublicGalleryPhoto').array().required(),
  }),

  PublicGalleryLink: a.customType({
    id: a.id().required(),
    title: a.string().required(),
    clientName: a.string().required(),
    eventDate: a.string(),
    shareToken: a.string().required(),
    createdAt: a.string().required(),
    photoCount: a.integer().required(),
    coverPhotoUrl: a.string(),
    coverThumbUrl: a.string(),
    previewPhotos: a.ref('PublicPreviewPhoto').array().required(),
  }),

  PublicPreviewPhoto: a.customType({
    id: a.id().required(),
    url: a.string().required(),
  }),

  getPublicGallery: a.query()
    .arguments({ token: a.string().required() })
    .returns(a.ref('PublicPhotoGallery'))
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(publicGalleryFunction)),

  listPublicGalleries: a.query()
    .returns(a.ref('PublicGalleryLink').array().required())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(publicGalleryFunction)),

  saveGalleryPhotoSelections: a.mutation()
    .arguments({
      token: a.string().required(),
      photoIds: a.string().array().required(),
    })
    .returns(a.boolean().required())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(publicGalleryFunction)),
}).authorization((allow) => [
  allow.resource(publicGalleryFunction),
])

export type Schema = ClientSchema<typeof schema>

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: {
      expiresInDays: 365,
    },
  },
})
