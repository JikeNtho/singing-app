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
