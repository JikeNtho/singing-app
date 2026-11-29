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
      vpHint: 'Glide slowly from your lowest comfortable note to your highest. Tap "Mark Break Point" the moment you feel your voice flip between chest and head voice.',
      vpModeTest: 'Test My Range',
      vpModeManual: 'Enter Manually',
      vpStartBtn: 'Start Range Test',
      vpStopBtn: 'Stop Test',
      vpMarkBreakBtn: 'Mark Break Point',
      vpLowestLabel: 'Lowest:',
      vpHighestLabel: 'Highest:',
      vpBreakLabel: 'Break point:',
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
      vpManualBreak: 'Break point (optional)',
      vpManualSaveBtn: 'Save',
      vpDefaultPicker: 'Start from a typical range',
      vpDefaultPickerHint: 'Based on typical published vocal ranges — just a starting point, everyone differs.',
      vpAgeLabel: 'Age group',
      vpVoiceTypeLabel: 'Voice type',
      vpApplyDefaultBtn: 'Apply',
      vpNone: 'None',
      vpManualInvalidRangeError: 'Lowest note must be below highest note.',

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

      tabSongs: 'Songs',
      songsNewSongBtn: '+ New Song',
      songsEmptyList: 'No songs yet — paste a YouTube link to get started.',
      songsBackToList: '← Back',
      songsUrlHint: 'Paste a YouTube link to a song.',
      songsUrlPlaceholder: 'https://www.youtube.com/watch?v=...',
      songsLookupBtn: 'Look Up',
      songsLookupError: 'Could not read that YouTube link. Please check it and try again.',
      songsConfirmTitleLabel: 'Song title',
      songsConfirmArtistLabel: 'Artist',
      songsSearchLyricsBtn: 'Search Lyrics',
      songsLyricsPreviewHint: 'Lyrics preview:',
      songsProfileLabel: 'Use profile:',
      songsStartAnalysisBtn: 'Start Analysis',
      songsNoLyricsFound: 'No lyrics found automatically.',
      songsPasteLyricsHint: 'Paste the lyrics yourself (without timing, lines won’t be color-coded).',
      songsPasteLyricsBtn: 'Use These Lyrics',
      songsPasteLyricsEmptyError: 'Please paste some lyrics text first.',
      songsNoProfileWarning: 'You haven’t saved a voice profile yet — go to the Voice Profile tab first for accurate coloring. You can still continue with a rough estimate.',
      songsStatusPending: 'Queued...',
      songsStatusDownloading: 'Downloading audio...',
      songsStatusSeparating: 'Separating vocals from instrumental (this takes a few minutes)...',
      songsStatusExtractingPitch: 'Extracting pitch from vocals...',
      songsStatusComputingZones: 'Matching pitch to your voice profile...',
      songsStatusDone: 'Done!',
      songsStatusError: 'Something went wrong.',
      songsProcessAnotherRunning: 'Another song is already being analyzed — please wait for it to finish.',
      songsRoughEstimateBanner: 'Your break point wasn’t set, so this uses a rough estimate (midpoint of your lowest/highest notes) instead.',
      songsZoneChest: 'Chest voice',
      songsZoneMixed: 'Mixed voice',
      songsZoneHead: 'Head voice',
      songsZoneUnknown: 'Not scored (no timing, or instrumental)',
      songsColoredForLabel: 'Colored for:',
      songsBreakPointUsedLabel: 'break point used:',
      songsNoProfileUsedLabel: 'No profile — used a rough default estimate',
      songsAddNoteBtn: 'Add note',
      songsNoteSaveBtn: 'Save',
      songsNoteCancelBtn: 'Cancel',
      songsNoteDeleteBtn: 'Delete',
      songsDeleteBtn: 'Delete Song',
      songsDeleteConfirm: 'Delete this song and all its notes? This cannot be undone.',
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
      vpHint: '慢慢从最低音滑到最高音，感觉到换声的那一刻点击"标记换声点"。',
      vpModeTest: '测试我的音域',
      vpModeManual: '手动输入',
      vpStartBtn: '开始音域测试',
      vpStopBtn: '停止测试',
      vpMarkBreakBtn: '标记换声点',
      vpLowestLabel: '最低音：',
      vpHighestLabel: '最高音：',
      vpBreakLabel: '换声点：',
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
      vpManualBreak: '换声点（可选）',
      vpManualSaveBtn: '保存',
      vpDefaultPicker: '从典型音域开始',
      vpDefaultPickerHint: '基于公开发表的典型音域数据，仅作参考起点，每个人都不一样。',
      vpAgeLabel: '年龄段',
      vpVoiceTypeLabel: '声音类型',
      vpApplyDefaultBtn: '应用',
      vpNone: '无',
      vpManualInvalidRangeError: '最低音必须低于最高音。',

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

      tabSongs: '歌曲',
      songsNewSongBtn: '+ 新建歌曲',
      songsEmptyList: '暂无歌曲 — 粘贴一个YouTube链接开始吧。',
      songsBackToList: '← 返回',
      songsUrlHint: '粘贴一首歌的YouTube链接。',
      songsUrlPlaceholder: 'https://www.youtube.com/watch?v=...',
      songsLookupBtn: '查找',
      songsLookupError: '无法读取该YouTube链接，请检查后重试。',
      songsConfirmTitleLabel: '歌曲名',
      songsConfirmArtistLabel: '歌手',
      songsSearchLyricsBtn: '搜索歌词',
      songsLyricsPreviewHint: '歌词预览：',
      songsProfileLabel: '使用档案：',
      songsStartAnalysisBtn: '开始分析',
      songsNoLyricsFound: '未能自动找到歌词。',
      songsPasteLyricsHint: '请自己粘贴歌词（没有时间信息，歌词将不会按技巧上色）。',
      songsPasteLyricsBtn: '使用这些歌词',
      songsPasteLyricsEmptyError: '请先粘贴歌词文本。',
      songsNoProfileWarning: '你还没有保存声音档案 — 建议先去"声音档案"标签页完成设置以获得更准确的上色。你也可以先用粗略估算继续。',
      songsStatusPending: '排队中...',
      songsStatusDownloading: '正在下载音频...',
      songsStatusSeparating: '正在分离人声与伴奏（需要几分钟）...',
      songsStatusExtractingPitch: '正在提取人声音高...',
      songsStatusComputingZones: '正在对照你的声音档案...',
      songsStatusDone: '完成！',
      songsStatusError: '出了点问题。',
      songsProcessAnotherRunning: '已有另一首歌正在分析中，请稍候。',
      songsRoughEstimateBanner: '你尚未设置换声点，这里使用了粗略估算（最低音与最高音的中点）代替。',
      songsZoneChest: '真声',
      songsZoneMixed: '混声',
      songsZoneHead: '假声',
      songsZoneUnknown: '未评分（无时间信息或伴奏段落）',
      songsColoredForLabel: '上色依据：',
      songsBreakPointUsedLabel: '使用的换声点：',
      songsNoProfileUsedLabel: '未使用档案 — 使用了粗略的默认估算',
      songsAddNoteBtn: '添加笔记',
      songsNoteSaveBtn: '保存',
      songsNoteCancelBtn: '取消',
      songsNoteDeleteBtn: '删除',
      songsDeleteBtn: '删除歌曲',
      songsDeleteConfirm: '删除这首歌和它的所有笔记？此操作无法撤销。',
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
