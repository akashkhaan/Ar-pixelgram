// Pixelgram AI — "photo edit karke do" pehchaano.
// own=true  → user apni / gallery wali photo edit karwana chahta hai (gallery kholo).
// own=false → koi photo nahi di, to bole hue description se nayi edited-look photo banao.
const PHOTO = /(photo|photos|foto|image|pic|pics|picture|tasveer|tasvir|selfie|dp|फोटो|फ़ोटो|तस्वीर|सेल्फी|पिक)/i;
const EDIT = /(edit|create|credit|kriyet|krieit|generate|क्रिएट|editing|edt|enhance|retouch|filter|एडिट|एडिटिंग|इडिट|फिल्टर|sudhar|सुधार|sundar bana|सुंदर बना|achha bana|acha bana|अच्छा बना|badal|बदल)/i;
const OWN = /(^|\s)(meri|mera|mere|meko|my|mine|apni|apna|apne|khud|gallery|galary|gallary|galleri|phone ki|phone wali|upload|मेरी|मेरा|मेरे|अपनी|अपना|अपने|खुद|गैलरी|गेलरी)(\s|$)/i;
const THIS_PHOTO = /((photo|foto|pic|फोटो|फ़ोटो|तस्वीर)\s+(ko|को))|((is|ye|yeh|इस|ये|यह)\s+(photo|foto|pic|फोटो|फ़ोटो|तस्वीर))/i;
const DROP = new Set(("photo photos foto image images pic pics picture tasveer tasvir selfie dp edit editing edt enhance retouch filter " +
  "create credit kriyet generate karke karo kar kardo kar do de do dena dedo dijiye dijie bana banao banake bana ke chahiye sudhar sundar achha acha badal badlo " +
  "mujhe muje meko mko mereko hame hume ai please plz pls koi sa si bhi ka ki ke ko aur or and me mein of a an the ek one " +
  "apne apni apna system galary gallary gallery meri mera my se wala wali wale jo kisi kisi bhi " +
  "फोटो फ़ोटो तस्वीर सेल्फी पिक एडिट एडिटिंग इडिट फिल्टर करके करो कर कर दो दो दे देना दीजिए बना बनाओ बनाके चाहिए सुधार सुंदर अच्छा बदल " +
  "मुझे मेरे हमें एआई प्लीज कोई सा सी भी का की के को और में एक अपने अपनी अपना सिस्टम मेरी मेरा गैलरी से वाला वाली वाले जो किसी").split(/\s+/));

/** { own, instruction, subject, count } jab photo edit ki baat ho, warna null. */
export function parsePhotoEditRequest(text) {
  const t = String(text || "").trim();
  if (!t || !EDIT.test(t) || !PHOTO.test(t)) return null;
  // "apne system me" = AI ka system, user ki photo nahi.
  const lower = ` ${t.toLowerCase().replace(/(apne|apni|apna|अपने|अपनी|अपना)\s+(system|सिस्टम)/g, " ")} `;
  // Gallery tabhi khulegi jab user khud "gallery" bole — "mere ko ... photo" par nahi.
  const own = /(gallery|galary|gallary|galleri|gallry|galery|गैलरी|गेलरी)/i.test(lower);
  void OWN; void THIS_PHOTO;
  const num = t.match(/\b(\d{1,2})\b/);
  const count = Math.min(Math.max(num ? Number(num[1]) : 1, 1), 4);
  const words = t.replace(/[?!.,।]/g, " ").split(/\s+/).filter(Boolean)
    .filter((w) => !DROP.has(w.toLowerCase()) && !/^\d+$/.test(w));
  const subject = words.join(" ").trim();
  return { own, instruction: t, subject: subject || "a beautiful portrait", count };
}

/** Nayi photo ke liye subject — editor se sajaayi hui professional photo jaisi. */
export function editedLookSubject(subject) {
  return `${subject}, professionally edited photo, beautiful color grading, soft glow, sharp details, cinematic lighting`;
}
