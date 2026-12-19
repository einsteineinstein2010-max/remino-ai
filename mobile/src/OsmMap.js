// A map with no API key: OpenStreetMap data (CARTO tiles) drawn by Leaflet inside a WebView.
// Replaces react-native-maps, whose Android map needs a Google Maps key in the built app:
// without one the installed app closed as soon as a map opened.
import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { colors } from './theme';

const html = (lat, lng, zoom) => `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#m{margin:0;height:100%;background:#E9E6DF}
.leaflet-control-attribution{font-size:9px}
.me{width:16px;height:16px;border-radius:50%;background:#2F6BFF;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,107,255,.2)}
#err{display:none;position:absolute;inset:0;align-items:center;justify-content:center;text-align:center;font:15px sans-serif;color:#555;padding:24px}</style>
</head><body><div id="m"></div><div id="err">The map could not load. Check your internet. You can still search for the place.</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o));}
if(!window.L){document.getElementById('err').style.display='flex';post({type:'error'});}
else{
  var map=L.map('m',{zoomControl:false,attributionControl:true}).setView([${lat},${lng}],${zoom});
  // Free map tiles with no key: OpenStreetMap first; if its tiles fail to load (it may refuse
  // apps), switch to Esri's street map. (CARTO now asks for an API key, so it is not used.)
  var osm=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'});
  var esri=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles &copy; Esri, OpenStreetMap contributors'});
  var bad=0,switched=false;
  osm.on('tileerror',function(){bad++;if(bad>=3&&!switched){switched=true;map.removeLayer(osm);esri.addTo(map);}});
  osm.addTo(map);
  var dot=null;
  map.on('dragstart zoomstart',function(){post({type:'user'});});
  map.on('moveend',function(){var c=map.getCenter();post({type:'move',lat:c.lat,lng:c.lng});});
  window.go=function(lat,lng,z){map.flyTo([lat,lng],z||map.getZoom(),{duration:0.4});};
  window.me=function(lat,lng){var ic=L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[22,22]});
    if(dot){dot.setLatLng([lat,lng]);}else{dot=L.marker([lat,lng],{icon:ic,interactive:false}).addTo(map);}};
  post({type:'ready'});
}
</script></body></html>`;

/**
 * Props: center {lat, lng} (where it opens), zoom, me {lat, lng} (blue dot, optional),
 * onMove({latitude, longitude}) after every move, onUserMove() when the person drags or zooms.
 * Ref: animateToRegion({latitude, longitude}) like react-native-maps.
 */
const OsmMap = forwardRef(function OsmMap({ center, zoom = 17, me, onMove, onUserMove, style }, ref) {
  const web = useRef(null);
  const [ready, setReady] = useState(false);
  // Built once: moving the map must not reload the page.
  const page = useMemo(() => html(center.lat, center.lng, zoom), []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (js) => { if (web.current) web.current.injectJavaScript(`${js};true;`); };
  useImperativeHandle(ref, () => ({
    animateToRegion: (r) => run(`window.go && window.go(${Number(r.latitude)},${Number(r.longitude)})`),
  }));
  React.useEffect(() => {
    if (ready && me) run(`window.me && window.me(${Number(me.lat)},${Number(me.lng)})`);
  }, [ready, me && me.lat, me && me.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMessage = (e) => {
    let m;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'ready') setReady(true);
    else if (m.type === 'user') onUserMove && onUserMove();
    else if (m.type === 'move') onMove && onMove({ latitude: m.lat, longitude: m.lng });
    else if (m.type === 'error') setReady(true);
  };

  return (
    <View style={style}>
      <WebView
        ref={web}
        source={{ html: page, baseUrl: 'https://remino.app/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        overScrollMode="never"
        style={{ flex: 1, backgroundColor: '#E9E6DF' }}
      />
      {!ready ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, st.loading]}>
          <ActivityIndicator color={colors.pink} />
          <Text style={st.text}>Loading the map...</Text>
        </View>
      ) : null}
    </View>
  );
});

export default OsmMap;

const st = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9E6DF' },
  text: { marginTop: 8, color: colors.muted },
});
