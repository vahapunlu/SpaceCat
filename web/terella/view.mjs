// Genuine Terella app-scene recording. No live globe/data SDK, iframe or analytics.
export const COPY = {
  en:['A little Earth. A world to discover.','Explore our planet in TERELLA, a mobile app from the maker of SPACE CAT.','Paid mobile app · iOS & Android','Recorded app visualization · not live data.','Pause motion','Play motion','Return to terminal'],
  tr:['Küçük bir Dünya. Keşfedilecek koca bir dünya.','SPACE CAT’in geliştiricisinden bir mobil uygulama: TERELLA ile gezegenimizi keşfet.','Ücretli mobil uygulama · iOS ve Android','Uygulamadan kaydedilmiş görselleştirme · canlı veri değildir.','Hareketi duraklat','Hareketi oynat','Terminale dön'],
  es:['Una pequeña Tierra. Un mundo por descubrir.','Explora nuestro planeta con TERELLA, una app móvil del creador de SPACE CAT.','App móvil de pago · iOS y Android','Visualización grabada de la app · no son datos en directo.','Pausar movimiento','Reproducir movimiento','Volver al terminal'],
  fr:['Une petite Terre. Un monde à découvrir.','Explorez notre planète avec TERELLA, une application mobile du créateur de SPACE CAT.','Application mobile payante · iOS et Android','Visualisation enregistrée dans l’application · données non en direct.','Mettre en pause','Animer le globe','Retour au terminal'],
  ja:['小さな地球。発見に満ちた世界。','SPACE CATの開発者によるモバイルアプリ、TERELLAで私たちの惑星を探索。','有料モバイルアプリ · iOS・Android','アプリの映像を収録したものです。リアルタイムのデータではありません。','動きを一時停止','動きを再生','ターミナルに戻る'],
  de:['Eine kleine Erde. Eine Welt zu entdecken.','Entdecke unseren Planeten mit TERELLA, einer mobilen App vom Entwickler von SPACE CAT.','Kostenpflichtige mobile App · iOS & Android','Aufgezeichnete App-Visualisierung · keine Live-Daten.','Bewegung pausieren','Bewegung abspielen','Zurück zum Terminal'],
  ru:['Маленькая Земля. Целый мир открытий.','Исследуйте нашу планету в TERELLA — мобильном приложении от создателя SPACE CAT.','Платное приложение · iOS и Android','Запись визуализации приложения · не данные в реальном времени.','Приостановить движение','Включить движение','Вернуться в терминал'],
  zh:['小小地球，等待探索的世界。','通过 SPACE CAT 开发者打造的手机应用 TERELLA，探索我们的星球。','付费手机应用 · iOS 和 Android','应用可视化录像，并非实时数据。','暂停动画','播放动画','返回终端']
};
export const STORES={ios:'https://apps.apple.com/app/id6808062323',android:'https://play.google.com/store/apps/details?id=watch.spacecat.gdelt'};
export const DATA_COPY={
  en:['Recorded data · 18 Sep 2026 · Not live','About this recording','Country colors show news tone, not danger levels. This scene combines news activity, earthquakes, thermal hot spots, aurora, the ISS orbit and scheduled launch markers. Camera motion is recorded; this is not an interactive globe.'],
  tr:['Kayıtlı veri · 18 Eylül 2026 · Canlı değil','Kayıt hakkında','Ülke renkleri tehlike seviyesini değil, haberlerin tonunu gösterir. Sahne; haber etkinliği, depremler, termal sıcak noktalar, aurora, ISS yörüngesi ve planlanmış fırlatma işaretlerini birleştirir. Kamera hareketi kayıtlıdır; bu etkileşimli bir küre değildir.'],
  es:['Datos grabados · 18 sep 2026 · No en directo','Acerca de la grabación','Los colores de los países indican el tono de las noticias, no niveles de peligro. La escena combina actividad informativa, terremotos, puntos calientes térmicos, auroras, la órbita de la ISS y lanzamientos programados. El movimiento de cámara está grabado; el globo no es interactivo.'],
  fr:['Données enregistrées · 18 sept. 2026 · Pas en direct','À propos de cet enregistrement','Les couleurs des pays indiquent le ton des nouvelles, pas le niveau de danger. La scène associe activité médiatique, séismes, points chauds thermiques, aurores, orbite de l’ISS et lancements programmés. Le mouvement de caméra est enregistré ; le globe n’est pas interactif.'],
  ja:['データ収録日：2026年9月18日 · ライブではありません','この映像について','国の色はニュースの論調を表し、危険度ではありません。ニュース活動、地震、熱異常点、オーロラ、ISSの軌道、予定された打ち上げ地点を組み合わせた映像です。カメラの動きは録画で、地球儀は操作できません。'],
  de:['Datenaufzeichnung · 18. Sept. 2026 · Nicht live','Über diese Aufnahme','Länderfarben zeigen den Ton der Nachrichten, nicht die Gefahrenstufe. Die Szene vereint Nachrichtenaktivität, Erdbeben, thermische Hotspots, Polarlichter, die ISS-Umlaufbahn und geplante Starts. Die Kamerabewegung ist aufgezeichnet; der Globus ist nicht interaktiv.'],
  ru:['Запись данных · 18 сентября 2026 · Не прямой эфир','Об этой записи','Цвета стран показывают тон новостей, а не уровень опасности. Сцена объединяет новостную активность, землетрясения, тепловые аномалии, сияния, орбиту МКС и запланированные запуски. Движение камеры записано; глобус не интерактивен.'],
  zh:['数据记录：2026年9月18日 · 非实时','关于这段录像','国家颜色表示新闻语气，而非危险等级。画面结合了新闻活动、地震、热异常点、极光、国际空间站轨道和计划发射标记。镜头运动为录像，地球仪不可交互。']
};
export function mount(host,{locale='en',onExit=()=>{},onLayout=()=>{}}={}){
  const c=COPY[locale]||COPY.en,data=DATA_COPY[locale]||DATA_COPY.en;
  host.innerHTML='<header><span>SPACE CAT / DISCOVERY / TERELLA</span><button type="button" data-exit>[ ESC / HOME ]</button></header><div class="terella-layout"><figure class="terella-world"><video muted loop playsinline preload="none" poster="/terella/data-world-v1.jpg"></video><button type="button" data-motion></button></figure><div class="terella-copy"><h2>TERELLA</h2><p class="terella-tagline"></p><p class="terella-description"></p><nav class="terella-links" aria-label="TERELLA iOS / Android"><a target="_blank" rel="noopener noreferrer" data-ios>[ iOS / APP STORE ]</a><a target="_blank" rel="noopener noreferrer" data-android>[ ANDROID / GOOGLE PLAY ]</a></nav><p class="terella-disclosure"></p></div></div><footer></footer>';
  const get=s=>host.querySelector(s),video=get('video'),motion=get('[data-motion]'),exit=get('[data-exit]');
  get('.terella-tagline').textContent=c[0];get('.terella-description').textContent=c[1];get('.terella-disclosure').textContent=c[2];get('footer').textContent=c[3];
  get('[data-ios]').href=STORES.ios;get('[data-android]').href=STORES.android;
  get('[data-ios]').textContent='[ iOS ]';get('[data-android]').textContent='[ ANDROID ]';
  get('[data-ios]').setAttribute('aria-label','TERELLA · iOS · App Store');get('[data-android]').setAttribute('aria-label','TERELLA · Android · Google Play');
  video.poster='/terella/data-world-v1.jpg';
  get('footer').textContent=data[0];
  const details=document.createElement('details'),summary=document.createElement('summary'),description=document.createElement('p'),sources=document.createElement('p');
  summary.textContent=data[1];description.textContent=data[2];
  sources.innerHTML='Sources: <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener noreferrer">GDELT</a> · USGS · NASA FIRMS · NOAA SWPC · CelesTrak · The Space Devs';
  details.append(summary,description,sources);get('footer').append(details);
  video.setAttribute('aria-label',data[0]);exit.setAttribute('aria-label',c[6]);video.muted=true;
  const preference=matchMedia('(prefers-reduced-motion: reduce)');
  let wanted=!preference.matches&&!navigator.connection?.saveData,visible=false,dead=false,failed=false;
  const unbind=[];
  function on(target,event,fn){target.addEventListener(event,fn);unbind.push(()=>target.removeEventListener(event,fn));}
  function label(){motion.textContent='[ '+(wanted?c[4]:c[5])+' ]';motion.setAttribute('aria-pressed',String(wanted));}
  function sync(){
    if(dead)return;
    label();
    if(!wanted||!visible||document.hidden||failed){video.pause();return;}
    if(!video.getAttribute('src'))video.src='/terella/data-world-v1.mp4';
    video.play().catch(()=>{if(dead)return;if(!wanted||!visible||document.hidden)return;wanted=false;label();});
  }
  on(motion,'click',()=>{wanted=!wanted;sync();});on(exit,'click',onExit);
  on(document,'keydown',event=>{if(event.key==='Escape'){event.preventDefault();onExit();}});
  on(document,'visibilitychange',sync);
  on(preference,'change',()=>{wanted=!preference.matches&&!navigator.connection?.saveData;sync();});
  on(video,'error',()=>{failed=true;wanted=false;video.pause();video.removeAttribute('src');video.load();motion.hidden=true;});
  on(video,'loadedmetadata',onLayout);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();},{threshold:.1});observer.observe(video);
  label();onLayout();
  return {destroy(){if(dead)return;dead=true;observer.disconnect();unbind.forEach(fn=>fn());video.pause();video.removeAttribute('src');video.load();host.replaceChildren();}};
}
