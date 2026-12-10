import { getStore } from '@netlify/blobs';
import { manejar } from '../../lib/api.mjs';

export default async (req) => {
  const store = getStore({ name: 'seguimiento-lealtad', consistency: 'strong' });
  return manejar(req, store, process.env.CODIGO_ACCESO);
};

export const config = { path: '/api/*' };
