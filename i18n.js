// Minimal i18n: a translations table, a toggle, and a helper for dynamic strings.
// Static text uses data-i18n="key" in the HTML; dynamic text (built in JS) calls I18N.t(key).

const I18N = (() => {
  const STORAGE_KEY = 'singingAssistant.lang';

  const translations = {
    en: {
      appTitle: 'Singing Assistant',
      tabLive: 'Live Pitch',
      tabProfile: 'Voice Profile',
      liveHint: 'Click Start, allow microphone access, then sing or hum a sustained note.',
      startBtn: 'Start',
      stopBtn: 'Stop',
      listening: 'Listening...',
      micError: 'Microphone access denied or unavailable.',
      vpModeTest: 'Test My Range',
      vpModeManual: 'Enter Manually',
      vpStartBtn: 'Start Range Test',
      vpStopBtn: 'Stop Test',
      vpLowestLabel: 'Lowest:',
      vpHighestLabel: 'Highest:',
      vpAgainBtn: 'Test Again',
      vpSaveBtn: 'Save Profile',
      vpNoBreakError: 'No clear pitch detected right now — please tap again while sustaining a note.',
      vpNeedTestError: 'Run the range test before saving.',
      vpNoSavedProfile: 'No saved profile yet.',
      vpLastSavedTitle: 'Last saved profile',
      vpDisclaimer: 'Note: this profile is stored only in this browser on this device — it is not backed up or synced.',
      vpManualHint: 'Not sure of your exact range? Pick a starting point below, then fine-tune it.',
      vpManualLowest: 'Lowest note',
      vpManualHighest: 'Highest note',
      vpManualSaveBtn: 'Save',
      vpDefaultPicker: 'Start from a typical range',
      vpDefaultPickerHint: 'Based on typical published vocal ranges — just a starting point, everyone differs.',
      vpAgeLabel: 'Age group',
      vpVoiceTypeLabel: 'Voice type',
      vpApplyDefaultBtn: 'Apply',
      vpNone: 'None',
      vpManualInvalidRangeError: 'Lowest note must be below highest note.',
      tabSongbook: 'Songbook',
      sbAddSample: '+ Add a sample song',
      sbScanComingSoon: 'Scanning a 简谱 photo isn’t built yet — the sample song is here so you can see how a score looks and check the layout.',
      sbNewSong: '+ New song',
      sbEdit: 'Edit',
      sbDoneEditing: 'Done',
      sbNewTitlePrompt: 'Song title:',
      sbNewArtistPrompt: 'Artist (optional):',
      sbNewKeyPrompt: 'Key marking, e.g. 1=C or 1=bE:',
      sbBadKey: 'That key marking wasn’t understood. Try something like 1=C, 1=bE or 1=#F.',
      seAudition: 'Hear it',
      seClose: 'Close',
      seDegree: 'Note',
      seOctave: 'Octave',
      seAccidental: 'Sharp / flat',
      seDuration: 'Length',
      seTie: 'Tie',
      seWord: 'word',
      seRealign: 'Moved note',
      seInsertAfter: 'Add after',
      seDelete: 'Delete',
      seRest: 'Rest',
      seUndo: 'Undo',
      seChanged: 'Changed',
      seEditLyrics: 'Edit words',
      seEditLyricsPrompt: 'Lyrics for this line:',
      seLyricsChanged: 'Lyrics changed',
      seNotesLostWord: 'notes lost their word',
      seShiftAll: 'Shift all',
      seAddLine: 'Add a line',
      seNewLinePrompt: 'Lyrics for the new line:',
      seLineAdded: 'Line added',
      sbEmpty: 'No songs yet.',
      sbAudioCheck: 'No sound? Tap here to test',
      sbAudioTestBtn: 'Play a test tone',
      sbUntitled: '(untitled)',
      sbBack: '← Back',
      sbDelete: 'Delete song',
      sbDeleteConfirm: 'Delete this song? This cannot be undone.',
      sbSampleLabel: 'sample',
      svPlayLine: 'Play this line',
      svTransposeUp: 'Up a semitone',
      svTransposeDown: 'Down a semitone',
      svOriginalKey: 'original key',
      svChest: 'Chest 真声',
      svMixed: 'Mixed 混声',
      svHead: 'Head 假声',
      svUnknown: 'Not scored',
      svNoProfile: 'No voice profile yet — notes are shown uncolored. Set one up on the Voice Profile tab.',
      svProfileIncomplete: 'This profile has no passaggi set, so notes are shown uncolored.',
      svEmptySong: 'This song has no notes yet.',
      vpMarkPrimoBtn: 'Mark Primo',
      vpMarkSecondoBtn: 'Mark Secondo',
      vpPrimoLabel: 'Primo (chest ends):',
      vpSecondoLabel: 'Secondo (head begins):',
      vpManualPrimo: 'Primo passaggio (chest ends)',
      vpManualSecondo: 'Secondo passaggio (head begins)',
      vpPassaggioReviewHint: 'Your old single break point has been split into two passaggi — the point where chest voice ends, and where head voice begins. The second one is what you marked before; the first is suggested from your range. Please check both look right.',
      vpPassaggioReviewConfirm: 'Looks right',
      vpPassaggioOrderError: 'The primo passaggio must be below the secondo.',
      vpHintTwoPassaggi: 'Glide slowly from your lowest comfortable note to your highest. Tap "Mark Primo" where your chest voice starts to strain, and "Mark Secondo" where you flip fully into head voice.',

      vpProfileLabel: 'Profile',
      vpNewProfileBtn: '+ New Profile',
      vpRenameProfileBtn: 'Rename',
      vpDeleteProfileBtn: 'Delete',
      vpDeleteProfileConfirm: 'Delete this profile? This cannot be undone.',
      vpNewProfileNamePrompt: 'Name for the new profile:',
      vpRenameProfilePrompt: 'New name:',
      vpDefaultProfileName: 'My Voice',
      vpNoProfilesYet: 'No profiles yet — create one to get started.',
      vpBreakTooHighWarning: 'This is very close to your highest note so far — make sure you’re marking where your voice flips, not just your top note.',

    },
    zh: {
      appTitle: '唱歌辅助',
      tabLive: '实时音高',
      tabProfile: '声音档案',
      liveHint: '点击开始，允许麦克风访问，然后唱或哼一个持续的音。',
      startBtn: '开始',
      stopBtn: '停止',
      listening: '正在聆听...',
      micError: '麦克风访问被拒绝或不可用。',
      vpModeTest: '测试我的音域',
      vpModeManual: '手动输入',
      vpStartBtn: '开始音域测试',
      vpStopBtn: '停止测试',
      vpLowestLabel: '最低音：',
      vpHighestLabel: '最高音：',
      vpAgainBtn: '重新测试',
      vpSaveBtn: '保存档案',
      vpNoBreakError: '当前没有检测到清晰的音高，请在持续发声时再试一次。',
      vpNeedTestError: '请先完成音域测试再保存。',
      vpNoSavedProfile: '暂无保存的档案。',
      vpLastSavedTitle: '上次保存的档案',
      vpDisclaimer: '注意：此档案仅保存在本设备的浏览器本地存储中，不会备份或同步。',
      vpManualHint: '不确定自己的音域？可以先选一个参考范围，再自己微调。',
      vpManualLowest: '最低音',
      vpManualHighest: '最高音',
      vpManualSaveBtn: '保存',
      vpDefaultPicker: '从典型音域开始',
      vpDefaultPickerHint: '基于公开发表的典型音域数据，仅作参考起点，每个人都不一样。',
      vpAgeLabel: '年龄段',
      vpVoiceTypeLabel: '声音类型',
      vpApplyDefaultBtn: '应用',
      vpNone: '无',
      vpManualInvalidRangeError: '最低音必须低于最高音。',
      tabSongbook: '歌本',
      sbAddSample: '+ 添加示例歌曲',
      sbScanComingSoon: '拍照识谱还没做好 —— 这首示例歌是用来看乐谱显示效果、确认排版的。',
      sbNewSong: '+ 新建歌曲',
      sbEdit: '编辑',
      sbDoneEditing: '完成',
      sbNewTitlePrompt: '歌曲名：',
      sbNewArtistPrompt: '歌手（可不填）：',
      sbNewKeyPrompt: '调号，例如 1=C 或 1=bE：',
      sbBadKey: '看不懂这个调号。试试 1=C、1=bE 或 1=#F 这样的写法。',
      seAudition: '试听',
      seClose: '关闭',
      seDegree: '音',
      seOctave: '高低',
      seAccidental: '升降',
      seDuration: '长短',
      seTie: '连音线',
      seWord: '字',
      seRealign: '已移动音符',
      seInsertAfter: '在后面加',
      seDelete: '删除',
      seRest: '休止符',
      seUndo: '撤销',
      seChanged: '已修改',
      seEditLyrics: '改歌词',
      seEditLyricsPrompt: '这一行的歌词：',
      seLyricsChanged: '歌词已修改',
      seNotesLostWord: '个音符没找到对应的字',
      seShiftAll: '整行移位',
      seAddLine: '加一行',
      seNewLinePrompt: '新一行的歌词：',
      seLineAdded: '已加一行',
      sbEmpty: '暂无歌曲。',
      sbAudioCheck: '没声音？点这里测试',
      sbAudioTestBtn: '播放测试音',
      sbUntitled: '（无标题）',
      sbBack: '← 返回',
      sbDelete: '删除歌曲',
      sbDeleteConfirm: '删除这首歌？此操作无法撤销。',
      sbSampleLabel: '示例',
      svPlayLine: '播放这一行',
      svTransposeUp: '升半音',
      svTransposeDown: '降半音',
      svOriginalKey: '原调',
      svChest: '真声',
      svMixed: '混声',
      svHead: '假声',
      svUnknown: '未评分',
      svNoProfile: '还没有声音档案 —— 音符暂不上色。请先在"声音档案"标签页设置。',
      svProfileIncomplete: '这个档案还没设置换声点，音符暂不上色。',
      svEmptySong: '这首歌还没有音符。',
      vpMarkPrimoBtn: '标记第一换声点',
      vpMarkSecondoBtn: '标记第二换声点',
      vpPrimoLabel: '第一换声点（真声到此）：',
      vpSecondoLabel: '第二换声点（假声由此）：',
      vpManualPrimo: '第一换声点（真声到此）',
      vpManualSecondo: '第二换声点（假声由此）',
      vpPassaggioReviewHint: '原来的单一换声点已拆成两个：真声结束的位置，和完全进入假声的位置。第二个是你之前标记的，第一个是根据你的音域推测的。请确认两个都合适。',
      vpPassaggioReviewConfirm: '没问题',
      vpPassaggioOrderError: '第一换声点必须低于第二换声点。',
      vpHintTwoPassaggi: '慢慢从最低音滑到最高音。真声开始吃力的地方点"标记第一换声点"，完全翻成假声的地方点"标记第二换声点"。',

      vpProfileLabel: '档案',
      vpNewProfileBtn: '+ 新建档案',
      vpRenameProfileBtn: '重命名',
      vpDeleteProfileBtn: '删除',
      vpDeleteProfileConfirm: '删除这个档案？此操作无法撤销。',
      vpNewProfileNamePrompt: '新档案的名称：',
      vpRenameProfilePrompt: '新名称：',
      vpDefaultProfileName: '我的声音',
      vpNoProfilesYet: '暂无档案 — 创建一个开始吧。',
      vpBreakTooHighWarning: '这个点非常接近你目前测到的最高音 — 请确认这是你换声的位置，而不是你的最高音。',

    },
  };

  function getLang() {
    return localStorage.getItem(STORAGE_KEY) || (navigator.language.startsWith('zh') ? 'zh' : 'en');
  }

  function t(key) {
    const lang = getLang();
    return (translations[lang] && translations[lang][key]) || translations.en[key] || key;
  }

  function applyStaticTranslations() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
    document.documentElement.lang = getLang();
    const toggleBtn = document.getElementById('lang-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = getLang() === 'en' ? '中文' : 'EN';
    }
  }

  function setLang(lang) {
    localStorage.setItem(STORAGE_KEY, lang);
    applyStaticTranslations();
    window.dispatchEvent(new Event('i18n:change'));
  }

  function init() {
    applyStaticTranslations();
    const toggleBtn = document.getElementById('lang-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        setLang(getLang() === 'en' ? 'zh' : 'en');
      });
    }
  }

  return { t, getLang, setLang, init };
})();

document.addEventListener('DOMContentLoaded', I18N.init);
