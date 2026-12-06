import { Navigate, useParams } from 'react-router-dom';
import { appPathForShareLink } from '@/lib/shareLinks';

/** pixelgram.cv/s/reel/<id> jaisa share link app ke andar khule to sahi page par bhej deta hai. */
export default function ShareLinkRedirect() {
  const { kind = '', id = '' } = useParams();
  return <Navigate to={appPathForShareLink(kind, id)} replace />;
}
