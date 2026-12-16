import React, { useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import VideosPage from './VideosPage';
import WatchVideoPage from './WatchVideoPage';

/**
 * YouTube jaisa: videos list hamesha peeche bani rehti hai aur watch page uske upar khulta hai.
 * Player neeche khinchne par peeche wahi list dikhti hai (white screen nahi), aur back par
 * list dobara load nahi hoti — scroll bhi wahi rehta hai.
 */
const VideosHub: React.FC = () => {
  const { pathname } = useLocation();
  const atList = pathname.replace(/\/+$/, '') === '/videos';
  const [listOn, setListOn] = useState(atList);
  useEffect(() => {
    if (atList) setListOn(true);
  }, [atList]);

  return (
    <>
      {listOn && <VideosPage />}
      <Routes>
        <Route path=":videoId" element={<WatchVideoPage />} />
        <Route path="*" element={null} />
      </Routes>
    </>
  );
};

export default VideosHub;
