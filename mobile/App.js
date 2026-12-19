import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { loadPrefs } from './src/prefs';
import Intro, { INTRO_BG } from './src/Intro';

// Load the saved theme first, then load the app. Every screen builds its styles when it is
// first loaded, so the colours must be known before that (that is why Main is required here
// and not imported at the top).
// The intro animation plays on top while the app loads underneath, then fades away.
export default function App() {
  const [ready, setReady] = useState(false);
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    loadPrefs().then((p) => {
      global.__REMINO_PREFS = p;
      setReady(true);
    });
  }, []);
  const Main = ready ? require('./src/Main').default : null;
  return (
    <View style={{ flex: 1, backgroundColor: intro || !ready ? INTRO_BG : undefined }}>
      {Main ? <Main /> : null}
      {intro ? <Intro onDone={() => setIntro(false)} /> : null}
    </View>
  );
}
