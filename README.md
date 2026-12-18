# Franco Digital

Portfolio personal para un diseñador y fotógrafo digital, con galerías privadas para clientes.

## Stack

- React 19 + TypeScript
- Vite
- AWS Amplify Gen 2
- Amazon Cognito para autenticación
- Amplify Data sobre AppSync/DynamoDB para galerías y metadatos
- Amazon S3 privado para las fotos
- Función Amplify para galerías públicas por token y URLs firmadas

## Desarrollo local

```bash
npm install
npm run dev
```

Mientras no exista una configuración real en `amplify_outputs.json`, el panel funciona en modo demo local usando `localStorage` e IndexedDB. Ese modo no comparte datos entre dispositivos.

## Verificación

```bash
npm run lint
npm run build
```

## Backend AWS

El backend está definido en `amplify/`:

- `amplify/auth/resource.ts`: Cognito y grupo `admins`.
- `amplify/data/resource.ts`: modelos `PhotoGallery` y `GalleryPhoto`, además de las operaciones públicas.
- `amplify/storage/resource.ts`: bucket S3 privado y permisos por grupo.
- `amplify/functions/public-gallery/`: consulta pública por token y guardado de selecciones.

La cuenta de AWS debe pertenecer al cliente. No se deben agregar claves secretas ni credenciales AWS al frontend.

Cuando el cliente tenga la cuenta lista, configurar AWS CLI y ejecutar:

```bash
npx ampx sandbox
```

El comando genera los recursos de Cognito, AppSync, DynamoDB, Lambda y S3, y actualiza `amplify_outputs.json`. Para producción, conectar el repositorio a AWS Amplify Hosting o ejecutar el despliegue desde un pipeline.

Después del primer despliegue:

1. Crear o invitar al usuario administrador desde Cognito.
2. Agregarlo al grupo `admins`.
3. Verificar que el archivo `amplify_outputs.json` quede actualizado.
4. Publicar el frontend.

## Galerías

El panel está disponible en `/admin` y las galerías compartibles usan `/galeria/<token>`. Las galerías públicas no exponen las tablas completas: una función valida el token, consulta únicamente galerías publicadas y entrega URLs temporales de S3.

La carga acepta JPG, PNG y WebP de hasta 6 MB por foto. Las imágenes se optimizan en el navegador antes de subirlas.
