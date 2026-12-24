/* MRWAN.AI — language layer. Arabic is the source text; EN maps it 1:1. */
(function () {
  'use strict';
  var EN = {
    "انسخ ذوقي": "Copy my taste",
    "إنت على": "You are on",
    "آخر نسخة": "latest",
    "اضغط للتحديث": "tap to update",
    "النسخة": "Build",
    "مش قادر أعدّل الإعجاب — جرّب تاني": "Could not change the like — try again",
    "مساحة التخزين مليانة — الأغنية مش هتتحفظ": "Storage is full — this track will not be saved",
    "كلمات": "Lyrics",
    "مفيش كلمات لسه — اكتب اسم الأغنية تحت واطلبها.": "No lyrics yet — type the song name below and request it.",
    "وصل الطلب — هتجهز قريب": "Request received",
    "مقدرتش أبعت الطلب": "Could not send the request",
    "اكتب اسم الأغنية": "Type a song name",
    "شغّل تراك الأول": "Play a track first",
    "متزامن ✓": "Synced ✓",
    "بيتزامن…": "Syncing…",
    "مش متزامن — محفوظ على الجهاز": "Not synced — saved on this device",
    "محفوظ على الجهاز": "Saved on this device",
    "اتنسخ — الصقه في الشات": "Copied — paste it in the chat",
    "مش قادر أقرا الذوق دلوقتي": "Can't read your taste right now",
    "فيها مشكلة": "Has a problem",
    "من غير ملاحظة": "no note",
    "اتسجلت المشكلة": "Problem saved",
    "شيلنا العلامة": "Flag removed",
    "اتنسخت — الصقها في الشات": "Copied — paste it in the chat",
    "انسخ الليست": "Copy the list",
    "مفيش أغاني متعلّمة": "No flagged songs",
    "من أي أغنية اضغط ⚑ واكتب المشكلة.": "Tap ⚑ on any song and write what is wrong.",
    "النسخ بيطلع سطر لكل أغنية: العنوان — الفنان — المشكلة. الصقه في الشات وأنا هنزّلها من مصدر تاني.": "Copy gives one line per song: title — artist — problem. Paste it in the chat and I will re-download each from another source.",
    "التراك ده لسه من غير ملف صوت — ضيف الملف وهو يشتغل": "This track has no audio file yet — add the file and it will play",
    " أغنية من غير ملف صوت لحد ما نضيفه": " songs have no audio file yet — add the files and they play",
    "بدون صوت لحد ما نضيفه": "no audio yet",
    "التراك ده لسه من غير ملف صوت — ضيف الملف وهو يشتغل": "This track has no audio file yet — add the file and it will play",
    "ذوقك": "Your taste",
    "ملخص": "Summary",
    " تشغيل": " plays",
    " أغنية": " songs",
    " إعجاب": " likes",
    "لسه": "warming up",
    "بدأ يفهم": "learning",
    "واضح": "clear",
    "فنانينك": "Your artists",
    "أكتر حاجة بتسمعها": "On repeat",
    "بتسمع امتى": "When you listen",
    "لسه بتعلّم ذوقك": "Still learning your taste",
    "استمع شوية وهبدأ أقترح عليك.": "Listen a bit and I'll start suggesting.",
    " تشغيل كمان.": " more plays.",
    "<h3>معمول لك</h3>": "<h3>Made for you</h3>",
    "لسه محتاج أسمع منك أكتر.": "I need to hear more from you.",
    "السجل": "History",
    "النهارده": "Today",
    "امبارح": "Yesterday",
    "سمعت": "Played",
    "مسح السجل": "Clear history",
    "لسه مسمعتش حاجة. شغّل أي أغنية وأنا هسجّل.": "Nothing played yet. Start a song and I'll log it.",
    "اتخطت": "Skipped",
    "كاملة": "Played through",
    "دوّرت على": "You searched for",
    "مفيش بحث مسجّل لسه.": "No searches logged yet.",
    "السجل مش متاح على المتصفح ده.": "History isn't available in this browser.",
    "اتمسح السجل": "History cleared",
    "الكيو الأوتوماتيك شغال": "Auto-queue on",
    "الكيو الأوتوماتيك مقفول": "Auto-queue off",
    "اتحفظت الكلمات": "Lyrics saved",
    "التراك مش متاح للتشغيل — محتاج ملف صوت": "This track can't play yet — it needs an audio file",
    "<div class=\"empty-state\"><p class=\"es-t\">مفيش حاجة في مكتبتك بـ«": "<div class=\"empty-state\"><p class=\"es-t\">Nothing in your library for «",
    "<p class=\"es-s\">البحث بيدوّر في مكتبتك بس: أغانيك، قوايمك، فنانينك وألبوماتك.</p>": "<p class=\"es-s\">Search looks inside your library only: your songs, playlists, artists and albums.</p>",
    "<button class=\"btn primary\" data-qclear=\"1\">امسح البحث</button><button class=\"btn\" data-go=\"import\">استورد من Spotify</button></div>": "<button class=\"btn primary\" data-qclear=\"1\">Clear search</button><button class=\"btn\" data-go=\"import\">Import from Spotify</button></div>",
    "<p class=\"es-s\">استورد بياناتك من Spotify أو ضيف ملفات صوت، وكل حاجة هتتجمع هنا.</p>": "<p class=\"es-s\">Import your Spotify data or add audio files, and everything collects here.</p>",
    "الملف الصوتي مش موجود على الجهاز": "That audio file isn't on this device anymore",
    "\" aria-label=\"اسحب\">≡</button>": "\" aria-label=\"Reorder\">≡</button>",
    " aria-label=\"خيارات\">⋯</button></div>": " aria-label=\"Options\">⋯</button></div>",
    "<span class=\"plcard-s\">بلاي ليست · ": "<span class=\"plcard-s\">Playlist · ",
    " أغنية": " songs",
    " أغنية · ": " songs · ",
    " أغنية في مكتبتك</span></span></button></div>": " songs in your library</span></span></button></div>",
    " أغنية</p></div></div>": " songs</p></div></div>",
    " أغنية</span></button>": " songs</span></button>",
    " أغنية</span></span></button>": " songs</span></span></button>",
    " ألبوم</p></div></div>": " album</p></div></div>",
    " إعجاب · ": " likes · ",
    " تراك جديد": " new tracks",
    " تشغيل": " plays",
    " تشغيل مسجّل</p>": " plays recorded</p>",
    " دقيقة": " min",
    " دقيقة</p></div></div>": " min</p></div></div>",
    " قايمة · ": " playlists · ",
    " ملف": " files",
    " ملف بتراكات موجودة · اتضاف ": " files matched to tracks · added ",
    " ملف صوت متخزن · ": " audio files stored · ",
    " ملف فشل": " files failed",
    " ميجا": " MB",
    " واتضافت الأغنية": " and the song was added",
    "\">الكل</button>": "\">See all</button>",
    "</span><span class=\"th-a\">فنان</span></span></button>": "</span><span class=\"th-a\">Artist</span></span></button>",
    "<button class=\"btn ghost\" data-album-shuffle=\"1\">عشوائي</button></div>": "<button class=\"btn ghost\" data-album-shuffle=\"1\">Shuffle</button></div>",
    "<button class=\"btn ghost\" data-artist-shuffle=\"1\">عشوائي</button></div>": "<button class=\"btn ghost\" data-artist-shuffle=\"1\">Shuffle</button></div>",
    "<button class=\"btn ghost\" data-liked-shuffle=\"1\">عشوائي</button></div>": "<button class=\"btn ghost\" data-liked-shuffle=\"1\">Shuffle</button></div>",
    "<button class=\"btn ghost\" data-shuffle-play=\"1\">عشوائي</button>": "<button class=\"btn ghost\" data-shuffle-play=\"1\">Shuffle</button>",
    "<button class=\"btn primary\" data-go=\"import\">استيراد بياناتي</button></div>": "<button class=\"btn primary\" data-go=\"import\">Import my data</button></div>",
    "<button class=\"btn primary\" data-qclear=\"1\">امسح البحث</button></div>": "<button class=\"btn primary\" data-qclear=\"1\">Clear search</button></div>",
    "<button class=\"iconbtn\" data-pl-menu=\"1\" aria-label=\"خيارات القايمة\">⋯</button></div>": "<button class=\"iconbtn\" data-pl-menu=\"1\" aria-label=\"Playlist options\">⋯</button></div>",
    "<div class=\"empty-state\"><p class=\"es-t\">مفيش أغاني معجب بها</p><p class=\"es-s\">اضغط القلب في شاشة التشغيل على أي أغنية.</p></div>": "<div class=\"empty-state\"><p class=\"es-t\">No liked songs yet</p><p class=\"es-s\">Tap the heart on the now-playing screen, or use ⋯ on any song.</p></div>",
    "<div class=\"empty-state\"><p class=\"es-t\">مفيش نتايج لـ«": "<div class=\"empty-state\"><p class=\"es-t\">No results for «",
    "<div class=\"empty-state\"><p class=\"es-t\">مكتبتك فاضية</p>": "<div class=\"empty-state\"><p class=\"es-t\">Your library is empty</p>",
    "<div class=\"pl-actions\"><button class=\"btn primary\" data-album-play=\"1\">تشغيل</button>": "<div class=\"pl-actions\"><button class=\"btn primary\" data-album-play=\"1\">Play</button>",
    "<div class=\"pl-actions\"><button class=\"btn primary\" data-artist-play=\"1\">تشغيل</button>": "<div class=\"pl-actions\"><button class=\"btn primary\" data-artist-play=\"1\">Play</button>",
    "<div class=\"pl-actions\"><button class=\"btn primary\" data-liked-play=\"1\">تشغيل</button>": "<div class=\"pl-actions\"><button class=\"btn primary\" data-liked-play=\"1\">Play</button>",
    "<div class=\"pl-actions\"><button class=\"btn primary\" data-playlist-play=\"1\">تشغيل</button>": "<div class=\"pl-actions\"><button class=\"btn primary\" data-playlist-play=\"1\">Play</button>",
    "<div class=\"pl-head\" style=\"align-items:center\"><div class=\"pl-info\"><p class=\"pl-kind\">قايمة</p>": "<div class=\"pl-head\" style=\"align-items:center\"><div class=\"pl-info\"><p class=\"pl-kind\">COLLECTION</p>",
    "<div class=\"pl-info\"><p class=\"pl-kind\">ألبوم</p><h1>": "<div class=\"pl-info\"><p class=\"pl-kind\">ALBUM</p><h1>",
    "<div class=\"pl-info\"><p class=\"pl-kind\">بلاي ليست</p><h1>": "<div class=\"pl-info\"><p class=\"pl-kind\">PLAYLIST</p><h1>",
    "<div class=\"pl-info\"><p class=\"pl-kind\">بلاي ليست</p><h1>الأغاني المعجب بها</h1>": "<div class=\"pl-info\"><p class=\"pl-kind\">PLAYLIST</p><h1>Liked songs</h1>",
    "<div class=\"pl-info\"><p class=\"pl-kind\">فنان</p><h1>": "<div class=\"pl-info\"><p class=\"pl-kind\">ARTIST</p><h1>",
    "<div class=\"sec-head\"><h3>أغاني</h3></div><div class=\"rows\">": "<div class=\"sec-head\"><h3>Songs</h3></div><div class=\"rows\">",
    "<div class=\"sec-head\"><h3>ألبومات</h3></div><div class=\"rows\">": "<div class=\"sec-head\"><h3>Albums</h3></div><div class=\"rows\">",
    "<div class=\"sec-head\"><h3>الأكثر تشغيل</h3><button class=\"link\" data-go=\"all:top\">الكل</button></div>": "<div class=\"sec-head\"><h3>Most played</h3><button class=\"link\" data-go=\"all:top\">See all</button></div>",
    "<div class=\"sec-head\"><h3>بحثت قبل كده</h3><button class=\"link\" data-clear-recents=\"1\">مسح</button></div>": "<div class=\"sec-head\"><h3>Recent searches</h3><button class=\"link\" data-clear-recents=\"1\">Clear</button></div>",
    "<div class=\"sec-head\"><h3>بلاي ليستات</h3></div><div class=\"rows\">": "<div class=\"sec-head\"><h3>Playlists</h3></div><div class=\"rows\">",
    "<div class=\"sec-head\"><h3>جرّب إحساس</h3></div><div class=\"chips\">": "<div class=\"sec-head\"><h3>Try a mood</h3></div><div class=\"chips\">",
    "<div class=\"sec-head\"><h3>شغّلت قريب</h3><button class=\"link\" data-go=\"all:recent\">الكل</button></div>": "<div class=\"sec-head\"><h3>Recently played</h3><button class=\"link\" data-go=\"all:recent\">See all</button></div>",
    "<div class=\"sec-head\"><h3>فنانين</h3></div><div class=\"rows\">": "<div class=\"sec-head\"><h3>Artists</h3></div><div class=\"rows\">",
    "<div class=\"sec-head\"><h3>قوايمك</h3><button class=\"link\" data-go=\"library\">الكل</button></div>": "<div class=\"sec-head\"><h3>Your playlists</h3><button class=\"link\" data-go=\"library\">See all</button></div>",
    "<div class=\"sec-head\"><h3>مكتبتك</h3><button class=\"link\" data-go=\"library\">الكل</button></div>": "<div class=\"sec-head\"><h3>Your library</h3><button class=\"link\" data-go=\"library\">See all</button></div>",
    "<h1 class=\"greet\">دوّر</h1>": "<h1 class=\"greet\">Search</h1>",
    "<h1 class=\"greet\">مكتبتي</h1><div class=\"seg\">": "<h1 class=\"greet\">Your library</h1><div class=\"seg\">",
    "<h1 class=\"greet\">نتايج «": "<h1 class=\"greet\">Results for «",
    "<p class=\"es-s\">استورد بياناتك من Spotify، أو دوّر على أي أغنية من فوق.</p>": "<p class=\"es-s\">Import your Spotify data, or search for any song above.</p>",
    "<p class=\"es-s\">جرّب اسم تاني، أو دوّر بالإنجليزي.</p>": "<p class=\"es-s\">Try another name, or search in English.</p>",
    "<p class=\"hint\">مفيش حاجة بعد كده.</p>": "<p class=\"hint\">Nothing after this.</p>",
    "<span class=\"cv\">↧</span><span class=\"th-main\"><span class=\"th-t\">استيراد من Spotify</span>": "<span class=\"cv\">↧</span><span class=\"th-main\"><span class=\"th-t\">Import from Spotify</span>",
    "<span class=\"plcard-t\">بلاي ليست جديدة</span><span class=\"plcard-s\">ابدأ من الأول</span></button>": "<span class=\"plcard-t\">New playlist</span><span class=\"plcard-s\">Start from scratch</span></button>",
    "<span class=\"th-a\">تصدير بياناتك — بيقرا في المتصفح بس</span></span></button></div>": "<span class=\"th-a\">Your export — read in the browser only</span></span></button></div>",
    "<span class=\"th-main\"><span class=\"th-t\">كل الأغاني</span>": "<span class=\"th-main\"><span class=\"th-t\">All songs</span>",
    "<span class=\"tile-cv heart\">♥</span><span class=\"tile-t\">الأغاني المعجب بها</span></button>": "<span class=\"tile-cv heart\">♥</span><span class=\"tile-t\">Liked songs</span></button>",
    "» إلى": "» to",
    "» موجودة في الكيو": "» is already in the queue",
    "» نهائي": "» for good",
    "» — المصدر مش راضي يفتح. جرّب أغنية تانية.": "» — the source won't open. Try another track.",
    "أضف «": "Add «",
    "أضف إلى بلاي ليست": "Add to playlist",
    "أغاني معجب بها": "Liked songs",
    "ألبوم": "Album",
    "ألبومات": "Albums",
    "سينجلز": "Singles",
    "أنت": "You",
    "إلغاء": "Cancel",
    "اتحركت": "Moved",
    "اتربط ": "Matched ",
    "اتشالت من القايمة": "Removed from playlist",
    "اتشالت من المعجب بها": "Removed from liked songs",
    "اتضاف ": "Added ",
    "اتضافت في ": "Added to ",
    "اتضافت للمعجب بها": "Added to liked songs",
    "اتعملت ": "Created ",
    "اختار YourLibrary.json أو Playlist1.json أو StreamingHistory*.json من تصدير حسابك.": "Pick YourLibrary.json, Playlist1.json or StreamingHistory*.json from your account export.",
    "اختار أغنية": "Choose a song",
    "اسم البلاي ليست": "Playlist name",
    "اضغط القلب في شاشة التشغيل أو من قائمة ⋯ على أي أغنية.": "Tap the heart on the now-playing screen, or ⋯ on any song.",
    "افتح مكتبتك": "Open your library",
    "الأكثر تشغيل": "Most played",
    "الألبوم متسجل من بياناتك بس من غير تراكات.": "This album is in your data but has no tracks yet.",
    "الألبومات بتظهر لوحدها لما تستورد بياناتك أو تضيف ملفات صوت.": "Albums appear once you import your data or add audio files.",
    "الاسم اتغير": "Name changed",
    "البيانات اتستوردت": "Your data was imported",
    "الفنانين بيتجمعوا من أغانيك المستوردة أو المضافة.": "Artists come from your imported or added songs.",
    "القايمة اتمسحت": "Playlist deleted",
    "القايمة فاضية": "This playlist is empty",
    "المتصفح ده مش بيدعم تخزين الملفات محليًا.": "This browser can't store files locally.",
    "المتصفح مش بيدعم تخزين الملفات": "This browser can't store files",
    "المصدر مش راضي يفتح الملف.": "The source won't open this file.",
    "المكتبة لسه مفيهاش تراكات ليه.": "Your library has no tracks for this artist yet.",
    "الملفات دي مفيهاش بيانات Spotify مفهومة.": "These files don't contain readable Spotify data.",
    "امسح «": "Delete «",
    "بضيف: ": "Adding: ",
    "بعد اللي شغال: ": "Next up: ",
    "بقرا الملفات…": "Reading your files…",
    "بقرا: ": "Reading: ",
    "تركيز": "Focus",
    "حاجة هادية": "Chill",
    "حزين": "Sad",
    "حصلت مشكلة وأنا بقرا الملفات. اتأكد إنها من تصدير Spotify (JSON) وجرب تاني.": "Something went wrong reading the files. Check they're the JSON files from your Spotify export and try again.",
    "خلص": "Done",
    "خيارات": "Options",
    "دوّر": "Search",
    "دوّر على أغاني": "Find songs",
    "دوّر على أغنية": "Find a song",
    "دوّر على أغنية أو استورد بياناتك عشان تبدأ.": "Search for a song, or import your data to get started.",
    "شغّلت قريب": "Recently played",
    "صباح": "Morning",
    "صباح الخير": "Good morning",
    "طاقة": "Energy",
    "فنانين": "Artists",
    "قرآن": "Quran",
    "قوايم": "Playlists",
    "كل الأغاني": "All songs",
    "ليل": "Night",
    "متأكد؟": "Are you sure?",
    "مساء الخير": "Good evening",
    "مش قادر أشغّل «": "Can't play «",
    "مفيش أغاني للفنان ده": "No songs for this artist",
    "مفيش أغاني معجب بها": "No liked songs",
    "مفيش أغاني هنا لسه": "Nothing here yet",
    "مفيش ألبومات لسه": "No albums yet",
    "مفيش تراكات للألبوم ده": "No tracks in this album",
    "مفيش حاجة شغالة دلوقتي": "Nothing is playing right now",
    "مفيش فنانين لسه": "No artists yet",
    "مفيش ملفات صوت متخزنة لسه.": "No audio files stored yet.",
    "من أي أغنية، اضغط ⋯ ← أضف إلى بلاي ليست.": "On any song, tap ⋯ → Add to playlist.",
    "موجودة في ": "Already in ",
    "♡ أضف إلى المعجب بها": "♡ Add to liked songs",
    "♥ شيل من المعجب بها": "♥ Remove from liked songs",
    "✎ غيّر الاسم": "✎ Rename",
    "✕ امسح البلاي ليست": "✕ Delete playlist",
    "✕ شيل من البلاي ليست": "✕ Remove from playlist",
    "＋ أضف إلى بلاي ليست": "＋ Add to playlist",
    "＋ بلاي ليست جديدة": "＋ New playlist",
    "\" aria-label=\"امسح ": "\" aria-label=\"Remove ",
    "الصوت اتضاف · ": "Audio added · ",
  };

  var lang = 'en';
  try { lang = localStorage.getItem('mb_lang') || 'en'; } catch (e) {}

  function t(s) {
    return (lang === 'en' && EN[s] !== undefined) ? EN[s] : s;
  }

  function applyStatic() {
    var i, el;
    var nodes = document.querySelectorAll('[data-en]');
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      if (el.dataset.arText === undefined) el.dataset.arText = el.textContent;
      el.textContent = lang === 'en' ? el.dataset.en : el.dataset.arText;
    }
    var phs = document.querySelectorAll('[data-en-ph]');
    for (i = 0; i < phs.length; i++) {
      el = phs[i];
      if (el.dataset.arPh === undefined) el.dataset.arPh = el.getAttribute('placeholder') || '';
      el.setAttribute('placeholder', lang === 'en' ? el.dataset.enPh : el.dataset.arPh);
    }
    var als = document.querySelectorAll('[data-en-al]');
    for (i = 0; i < als.length; i++) {
      el = als[i];
      if (el.dataset.arAl === undefined) el.dataset.arAl = el.getAttribute('aria-label') || '';
      el.setAttribute('aria-label', lang === 'en' ? el.dataset.enAl : el.dataset.arAl);
    }
  }

  function set(l, save) {
    lang = (l === 'ar') ? 'ar' : 'en';
    if (save) { try { localStorage.setItem('mb_lang', lang); } catch (e) {} }
    var root = document.documentElement;
    root.lang = lang;
    root.dir = (lang === 'ar') ? 'rtl' : 'ltr';
    applyStatic();
    var btns = document.querySelectorAll('[data-lang]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', btns[i].dataset.lang === lang ? 'true' : 'false');
    }
    if (window.__relang) { try { window.__relang(); } catch (e) {} }
  }

  window.I18N = { t: t, set: set, lang: function () { return lang; }, apply: applyStatic };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { set(lang, false); });
  } else { set(lang, false); }
})();
