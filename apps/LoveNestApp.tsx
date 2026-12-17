import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, Check, GearSix, Heart, Plus, Sparkle, Trash } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import TokenImg from '../components/os/TokenImg';
import ImageGenDialog, { type ImageGenDialogPayload } from '../components/imagegen/ImageGenDialog';
import ImageGenSettingsModal from '../components/imagegen/ImageGenSettingsModal';
import { LOVE_NEST_COLORS, LOVE_NEST_SCRIPT_FONT, LOVE_NEST_STYLES } from '../components/imagegen/loveNestTheme';
import { createCharacterPhotoIdea } from '../utils/imageGenDirector';
import { processImageToBlob } from '../utils/file';
import { putImageBlobDeduped } from '../utils/blobRef';
import {
  describeImageGenError,
  generateImage,
  isImageGenConfigured,
  loadImageGenConfig,
  resolveImageReferences,
  storeGeneratedImage,
} from '../utils/imageGenService';
import {
  LOVE_NEST_MAX_PHOTOS,
  loadLoveNestPhotos,
  makeLoveNestPhotoId,
  pickLoveNestShowcasePhotos,
  saveLoveNestPhotos,
  sortLoveNestPhotosForDisplay,
  type LoveNestPhoto,
} from '../utils/loveNestStore';
import type { CharacterProfile } from '../types';

const S = LOVE_NEST_STYLES;
const C = LOVE_NEST_COLORS;

const formatTime = (ts: number) => {
  try {
    return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch { return ''; }
};

const LoveNestApp: React.FC = () => {
  const { closeApp, characters, activeCharacterId, userProfile, apiConfig, addToast } = useOS();
  const [selectedCharId, setSelectedCharId] = useState<string>(() => {
    if (activeCharacterId && characters.some(c => c.id === activeCharacterId)) return activeCharacterId;
    return characters[0]?.id || '';
  });
  const [photos, setPhotos] = useState<LoveNestPhoto[]>([]);
  const photosRef = useRef<LoveNestPhoto[]>([]);
  photosRef.current = photos;
  const [loadingPhotos, setLoadingPhotos] = useState(true);
  const [view, setView] = useState<'home' | 'myLove'>('home');
  const [showSettings, setShowSettings] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualPrompt, setManualPrompt] = useState('');
  const [detailPhotoId, setDetailPhotoId] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [shootingStage, setShootingStage] = useState('');
  const [configReady, setConfigReady] = useState(() => isImageGenConfigured(loadImageGenConfig()));
  const [configModel, setConfigModel] = useState(() => loadImageGenConfig().model);
  const [importingPhotos, setImportingPhotos] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  // 首页手风琴 & 指定展示照片
  const [activeShowcaseIndex, setActiveShowcaseIndex] = useState<number | null>(null);
  const [showcasePickerOpen, setShowcasePickerOpen] = useState(false);
  const [showcaseDraft, setShowcaseDraft] = useState<Set<string>>(new Set());

  // 「My Love」展示界面：长按管理、多选、收藏/删除
  const [manageMode, setManageMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);

  useEffect(() => {
    if (!characters.length) { setSelectedCharId(''); return; }
    if (!characters.some(c => c.id === selectedCharId)) {
      setSelectedCharId(activeCharacterId && characters.some(c => c.id === activeCharacterId) ? activeCharacterId : characters[0].id);
    }
  }, [characters, activeCharacterId, selectedCharId]);

  useEffect(() => {
    let cancelled = false;
    loadLoveNestPhotos().then(list => {
      if (cancelled) return;
      photosRef.current = list;
      setPhotos(list);
      setLoadingPhotos(false);
    });
    return () => { cancelled = true; };
  }, []);

  const refreshConfig = useCallback(() => {
    const cfg = loadImageGenConfig();
    setConfigReady(isImageGenConfigured(cfg));
    setConfigModel(cfg.model);
  }, []);

  const char: CharacterProfile | undefined = useMemo(
    () => characters.find(c => c.id === selectedCharId) || characters.find(c => c.id === activeCharacterId) || characters[0],
    [characters, selectedCharId, activeCharacterId],
  );
  const charPhotos = useMemo(() => photos.filter(p => p.charId === char?.id), [photos, char?.id]);
  const sortedCharPhotos = useMemo(() => sortLoveNestPhotosForDisplay(charPhotos), [charPhotos]);
  const showcasePhotos = useMemo(() => pickLoveNestShowcasePhotos(charPhotos), [charPhotos]);
  const safeShowcaseIndex = activeShowcaseIndex !== null && activeShowcaseIndex < showcasePhotos.length ? activeShowcaseIndex : null;
  const detailPhoto = detailPhotoId ? photos.find(p => p.id === detailPhotoId) || null : null;
  const selectedPhotos = useMemo(() => photos.filter(p => selectedIds.has(p.id)), [photos, selectedIds]);
  const allSelectedFavorite = selectedPhotos.length > 0 && selectedPhotos.every(p => p.favorite);

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => clearLongPress(), [clearLongPress]);

  const exitManageMode = useCallback(() => {
    clearLongPress();
    setManageMode(false);
    setSelectedIds(new Set());
    longPressFiredRef.current = false;
  }, [clearLongPress]);

  useEffect(() => {
    setActiveShowcaseIndex(null);
    setDetailPhotoId(null);
    setView('home');
    exitManageMode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char?.id]);

  const applyPhotos = useCallback(async (next: LoveNestPhoto[]) => {
    const trimmed = next.slice(0, LOVE_NEST_MAX_PHOTOS);
    photosRef.current = trimmed;
    setPhotos(trimmed);
    await saveLoveNestPhotos(trimmed);
  }, []);

  const addPhoto = useCallback(async (photo: LoveNestPhoto) => {
    await applyPhotos([photo, ...photosRef.current]);
  }, [applyPhotos]);

  const handleToggleFavoriteOne = useCallback(async (photo: LoveNestPhoto) => {
    const next = photosRef.current.map(p => p.id === photo.id ? { ...p, favorite: p.favorite ? undefined : true } : p);
    await applyPhotos(next);
    addToast(photo.favorite ? '已取消收藏' : '已收藏，收藏的照片会靠前展示', 'success');
  }, [applyPhotos, addToast]);

  const handleDeletePhotos = useCallback(async (ids: Set<string>, after?: () => void) => {
    if (!ids.size) return;
    const next = photosRef.current.filter(p => !ids.has(p.id));
    await applyPhotos(next);
    after?.();
    addToast(`已从爱巢删除 ${ids.size} 张照片`, 'success');
  }, [applyPhotos, addToast]);

  const handleDeletePhoto = useCallback(async (photo: LoveNestPhoto) => {
    if (typeof window !== 'undefined' && !window.confirm('从爱巢删除这张照片？')) return;
    try {
      await handleDeletePhotos(new Set([photo.id]), () => setDetailPhotoId(null));
    } catch (error: any) {
      addToast(`删除失败：${error?.message || '存储不可用'}`, 'error');
    }
  }, [handleDeletePhotos, addToast]);

  const handleFavoriteSelected = useCallback(async () => {
    if (!selectedIds.size) return;
    const nextFav = !allSelectedFavorite;
    const next = photosRef.current.map(p => selectedIds.has(p.id) ? { ...p, favorite: nextFav ? true : undefined } : p);
    await applyPhotos(next);
    addToast(nextFav ? '已收藏，收藏的照片会靠前展示' : '已取消收藏', 'success');
    exitManageMode();
  }, [selectedIds, allSelectedFavorite, applyPhotos, addToast, exitManageMode]);

  const handleDeleteSelected = useCallback(async () => {
    if (!selectedIds.size) return;
    if (typeof window !== 'undefined' && !window.confirm(`确定删除选中的 ${selectedIds.size} 张照片吗？`)) return;
    try {
      await handleDeletePhotos(new Set(selectedIds), exitManageMode);
    } catch (error: any) {
      addToast(`删除失败：${error?.message || '存储不可用'}`, 'error');
    }
  }, [selectedIds, handleDeletePhotos, exitManageMode, addToast]);

  const handleManualConfirm = useCallback(async (payload: ImageGenDialogPayload) => {
    if (!char) throw new Error('请先在神经链接里创建角色');
    const photo: LoveNestPhoto = {
      id: makeLoveNestPhotoId(),
      charId: char.id,
      url: payload.token,
      prompt: payload.prompt,
      createdAt: Date.now(),
      source: 'manual',
      referenceLabels: payload.references.map(r => r.label),
    };
    await addPhoto(photo);
    setManualPrompt('');
    addToast('已保存到爱巢相册', 'success');
  }, [char, addPhoto, addToast]);

  const handleShoot = useCallback(async () => {
    if (!char || shooting) return;
    if (!apiConfig?.baseUrl || !apiConfig?.apiKey || !apiConfig?.model) {
      addToast('请先在设置里配置聊天 API，「让他拍照」需要 TA 先动脑想画面', 'error');
      return;
    }
    const targetChar = char;
    setShooting(true);
    setShootingStage('TA 正在翻看你们最近的聊天和记忆…');
    try {
      const idea = await createCharacterPhotoIdea({ char: targetChar, user: userProfile, apiConfig });
      setShootingStage('TA 举起相机，正在拍下这个瞬间…');
      const references = resolveImageReferences(idea.refs, targetChar, userProfile);
      const result = await generateImage({ prompt: idea.prompt, references });
      const token = await storeGeneratedImage(result.dataUrl);
      const photo: LoveNestPhoto = {
        id: makeLoveNestPhotoId(),
        charId: targetChar.id,
        url: token,
        prompt: idea.prompt,
        caption: idea.caption || undefined,
        createdAt: Date.now(),
        source: 'char_photo',
        referenceLabels: references.map(r => r.label),
      };
      await addPhoto(photo);
      setDetailPhotoId(photo.id);
      addToast(`${targetChar.name} 拍好了一张照片，已放进爱巢`, 'success');
    } catch (error) {
      addToast(`拍照失败：${describeImageGenError(error)}`, 'error');
    } finally {
      setShooting(false);
      setShootingStage('');
    }
  }, [char, shooting, apiConfig, userProfile, addPhoto, addToast]);

  const handleImportPhotos = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (!files.length || !char) return;
    setImportingPhotos(true);
    let imported = 0;
    try {
      const added: LoveNestPhoto[] = [];
      const baseTime = Date.now();
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        try {
          const blob = await processImageToBlob(file, { maxWidth: 1600, quality: 0.9 });
          const { token } = await putImageBlobDeduped(blob);
          added.push({
            id: makeLoveNestPhotoId(),
            charId: char.id,
            url: token,
            prompt: '',
            originalName: file.name,
            createdAt: baseTime + imported,
            source: 'imported',
          });
          imported++;
        } catch (error: any) {
          console.warn('[LoveNest] import photo failed', file.name, error);
          addToast(`${file.name} 导入失败：${error?.message || '图片处理失败'}`, 'error');
        }
      }
      if (added.length > 0) {
        await applyPhotos([...added, ...photosRef.current]);
        addToast(`已从本地图库导入 ${added.length} 张照片到爱巢`, 'success');
      }
    } catch (error: any) {
      addToast(`导入失败：${error?.message || '存储不可用'}`, 'error');
    } finally {
      setImportingPhotos(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  }, [char, applyPhotos, addToast]);

  const openShowcasePicker = () => {
    setShowcaseDraft(new Set(showcasePhotos.map(p => p.id)));
    setShowcasePickerOpen(true);
  };
  const toggleShowcaseDraft = (id: string) => {
    setShowcaseDraft(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size >= 4) { addToast('入口手风琴最多选择 4 张照片', 'info'); return prev; }
      else next.add(id);
      return next;
    });
  };
  const saveShowcase = async () => {
    if (!char) return;
    const next = photosRef.current.map(p => p.charId === char.id ? { ...p, showcase: showcaseDraft.has(p.id) ? true : undefined } : p);
    await applyPhotos(next);
    setShowcasePickerOpen(false);
    setActiveShowcaseIndex(null);
    addToast(showcaseDraft.size ? '入口展示照片已更新' : '已恢复默认：最近四张', 'success');
  };
  const resetShowcase = async () => {
    if (!char) return;
    const next = photosRef.current.map(p => p.charId === char.id ? { ...p, showcase: undefined } : p);
    await applyPhotos(next);
    setShowcasePickerOpen(false);
    setActiveShowcaseIndex(null);
    addToast('已恢复默认：最近四张', 'success');
  };

  const enterManageMode = (photoId?: string) => {
    setManageMode(true);
    setSelectedIds(new Set(photoId ? [photoId] : []));
  };
  const toggleSelected = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const beginLongPress = (photo: LoveNestPhoto) => {
    if (manageMode) return;
    clearLongPress();
    longPressFiredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressFiredRef.current = true;
      enterManageMode(photo.id);
    }, 560);
  };
  const handleMyLovePhotoClick = (photo: LoveNestPhoto) => {
    // 长按触发管理模式的同一次 pointerup 还会补发 click：必须先吞掉它，
    // 否则刚被长按选中的那张会在 click 里立刻被取消选中。
    if (longPressFiredRef.current) { longPressFiredRef.current = false; return; }
    if (manageMode) { toggleSelected(photo.id); return; }
    setDetailPhotoId(photo.id);
  };
  const openMyLove = () => {
    exitManageMode();
    setView('myLove');
  };
  const backToHome = () => {
    exitManageMode();
    setDetailPhotoId(null);
    setView('home');
  };

  if (view === 'myLove' && char) {
    return (
      <div className="h-full w-full flex flex-col overflow-hidden animate-fade-in" style={S.screen}>
        {/* My Love header */}
        <div className="shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)', background: C.bg, backdropFilter: 'blur(12px)' }}>
          <div className="flex items-center justify-between px-4 pt-2">
            <button type="button" onClick={backToHome} className="flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold active:scale-95" style={S.raisedButton}>
              <ArrowLeft className="w-4 h-4" weight="bold" /> 返回爱巢
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                disabled={importingPhotos}
                className="w-10 h-10 rounded-full flex items-center justify-center active:scale-95 disabled:opacity-50"
                style={S.raisedButton}
                aria-label="从本地图库导入照片"
                title="从本地图库导入照片"
              >
                {importingPhotos ? <span className="text-[9px] font-bold">导入中</span> : <Plus className="w-5 h-5" weight="bold" />}
              </button>
              <input ref={importInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleImportPhotos} />
            </div>
          </div>
          <div className="text-center pb-4 pt-2">
            <div style={{ fontFamily: LOVE_NEST_SCRIPT_FONT, fontSize: 58, lineHeight: 1.05, color: C.title, textShadow: '3px 3px 7px rgba(168,116,121,0.25), -2px -2px 6px rgba(255,253,248,0.95)' }}>
              My Love
            </div>
            <div className="text-[11px] tracking-[0.3em] mt-1" style={{ color: C.inkSoft }}>OUR LITTLE MOMENTS</div>
          </div>
        </div>

        <div className={`flex-1 overflow-y-auto ${manageMode ? 'pb-36' : 'pb-16'}`}>
          {manageMode && (
            <div className="mx-4 mt-3 rounded-2xl px-4 py-3 flex items-center justify-between" style={S.inset}>
              <span className="text-xs font-bold" style={{ color: C.ink }}>已选择 {selectedIds.size} 张</span>
              <button type="button" onClick={exitManageMode} className="text-xs font-bold px-3 py-1.5 rounded-full" style={S.raisedButton}>
                完成
              </button>
            </div>
          )}
          {loadingPhotos ? (
            <div className="py-16 text-center text-xs" style={{ color: C.inkSoft }}>正在打开相册…</div>
          ) : sortedCharPhotos.length === 0 ? (
            <div className="mx-6 mt-8 rounded-[1.75rem] p-8 text-center text-xs leading-6" style={{ ...S.surface, color: C.inkSoft }}>
              还没有照片。<br />回到爱巢写一句画面描述，或让 TA 拿起相机拍一张。
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 px-4 mt-4">
              {sortedCharPhotos.map(photo => {
                const selected = selectedIds.has(photo.id);
                return (
                  <button
                    key={photo.id}
                    type="button"
                    aria-label={manageMode ? `选择照片：${photo.prompt || photo.originalName || '爱巢照片'}` : `查看照片：${photo.prompt || photo.originalName || '爱巢照片'}`}
                    className="relative aspect-square overflow-hidden rounded-[1.4rem] text-left active:scale-[.985] transition-transform select-none"
                    style={{
                      background: selected ? C.bgAlt : C.bg,
                      boxShadow: 'none',
                      padding: 0,
                      borderRadius: 22,
                      outline: selected ? `2px solid ${C.accent}` : 'none',
                      outlineOffset: selected ? 1 : undefined,
                      touchAction: 'manipulation',
                    }}
                    onPointerDown={() => beginLongPress(photo)}
                    onPointerUp={clearLongPress}
                    onPointerCancel={clearLongPress}
                    onPointerLeave={clearLongPress}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => handleMyLovePhotoClick(photo)}
                  >
                    <TokenImg value={photo.url} alt={photo.prompt || photo.originalName || '爱巢照片'} className="w-full h-full object-cover rounded-[1.4rem]" loading="lazy" />
                    {photo.favorite && (
                      <span className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: C.bgAlt }}>
                        <Heart className="w-4 h-4" weight="fill" style={{ color: C.accentStrong }} />
                      </span>
                    )}
                    {manageMode && (
                      <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center" style={{ background: selected ? C.accent : C.bg }}>
                        {selected && <Check className="w-4 h-4" weight="bold" style={{ color: C.accentText }} />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {manageMode && (
          <div className="fixed inset-x-3 bottom-4 z-30 rounded-[1.6rem] p-3 flex gap-2" style={S.surfaceAlt}>
            <button type="button" onClick={handleFavoriteSelected} disabled={!selectedIds.size} className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98] disabled:opacity-45 flex items-center justify-center gap-1.5" style={S.accentButton}>
              <Heart className="w-4 h-4" weight={allSelectedFavorite ? 'regular' : 'fill'} />
              {allSelectedFavorite ? '取消收藏' : '收藏'}
            </button>
            <button type="button" onClick={handleDeleteSelected} disabled={!selectedIds.size} className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98] disabled:opacity-45 flex items-center justify-center gap-1.5" style={{ ...S.raisedButton, color: C.danger }}>
              <Trash className="w-4 h-4" weight="bold" /> 删除
            </button>
          </div>
        )}

        {detailPhoto && (
          <PhotoDetailModal
            photo={detailPhoto}
            charName={char.name}
            onClose={() => setDetailPhotoId(null)}
            onToggleFavorite={() => handleToggleFavoriteOne(detailPhoto)}
            onDelete={() => handleDeletePhoto(detailPhoto)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden animate-fade-in" style={S.screen}>
      {/* Header */}
      <div className="shrink-0 sticky top-0 z-20" style={{ paddingTop: 'var(--chrome-top)', background: C.bg, backdropFilter: 'blur(12px)' }}>
        <div className="flex items-center gap-2 px-4 py-3">
          <button type="button" onClick={closeApp} className="w-10 h-10 rounded-full flex items-center justify-center active:scale-95" style={S.raisedButton} aria-label="返回桌面">
            <ArrowLeft className="w-5 h-5" weight="bold" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Heart weight="fill" className="w-5 h-5" style={{ color: C.accentStrong }} />
              <h1 className="text-lg font-black tracking-wide" style={{ color: C.ink }}>爱巢</h1>
            </div>
            <p className="text-[10px] mt-0.5" style={{ color: C.inkSoft }}>只属于你们的私密影集</p>
          </div>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold active:scale-95"
            style={S.raisedButton}
            title="生图设置"
          >
            <GearSix className="w-4 h-4" weight="bold" /> 生图设置
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-24">
        {!characters.length || !char ? (
          <div className="mx-6 mt-8 rounded-[1.75rem] p-8 text-center text-sm leading-6" style={{ ...S.surface, color: C.inkSoft }}>
            还没有角色，先到「神经链接」里创建或导入一位角色，再回来布置爱巢。
          </div>
        ) : (
          <>
            {characters.length > 1 && (
              <div className="px-4 pt-4">
                <div className="text-[10px] font-bold tracking-widest mb-2" style={{ color: C.inkSoft }}>选择爱巢的主人</div>
                <div className="flex gap-2 overflow-x-auto pb-2">
                  {characters.map(c => {
                    const active = c.id === char.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCharId(c.id)}
                        className={`shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full transition-all ${active ? 'scale-[.99]' : ''}`}
                        style={active ? S.pressed : S.raisedButton}
                      >
                        <TokenImg value={c.avatar} alt={c.name} className="w-7 h-7 rounded-full object-cover" />
                        <span className="text-xs font-bold max-w-[96px] truncate" style={{ color: active ? C.ink : C.inkSoft }}>{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="px-4 pt-4 space-y-4">
              {/* Config / reference status */}
              <div className="rounded-[1.5rem] p-4" style={S.surface}>
                <div className="flex flex-col items-start gap-1.5 text-[11px]">
                  <span style={{ color: configReady ? C.success : C.warning, fontWeight: 700 }}>
                    {configReady ? '● 生图接口已配置' : '● 生图接口未配置'} {configReady ? `· ${configModel}` : ''}
                  </span>
                  <span style={{ color: char.faceRefImage ? C.success : C.warning }}>{char.faceRefImage ? '✓' : '○'} {char.name} 的锁脸照{char.faceRefImage ? '已就绪' : '未上传'}</span>
                  <span style={{ color: userProfile.faceRefImage ? C.success : C.warning }}>{userProfile.faceRefImage ? '✓' : '○'} 我的锁脸照{userProfile.faceRefImage ? '已就绪' : '未上传'}</span>
                </div>
              </div>

              {/* Manual generate */}
              <div className="rounded-[1.6rem] p-4" style={S.surface}>
                <div className="flex items-center gap-2 mb-2.5">
                  <Sparkle className="w-4 h-4" weight="fill" style={{ color: C.accentStrong }} />
                  <h2 className="text-sm font-black" style={{ color: C.ink }}>你的此刻</h2>
                </div>
                <textarea
                  value={manualPrompt}
                  onChange={(e) => setManualPrompt(e.target.value)}
                  rows={3}
                  className="w-full rounded-2xl px-3 py-2.5 text-sm outline-none resize-y leading-5"
                  style={{ ...S.inset, color: C.ink }}
                />
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (!manualPrompt.trim()) {
                        addToast('先写一句想拍的画面吧', 'info');
                        return;
                      }
                      setShowManual(true);
                    }}
                    className="w-full rounded-2xl py-2.5 text-sm font-black active:scale-[.98]"
                    style={{ ...S.accentButton, color: C.ink }}
                  >
                    开始拍照
                  </button>
                </div>
                <p className="text-[10px] mt-2 leading-4" style={{ color: C.inkFaint }}>会先打开预览，点「保存到爱巢」后才写入相册；可勾选两人的锁脸参考照。</p>
              </div>

              {/* Let him/her shoot */}
              <div className="rounded-[1.6rem] p-4" style={{ ...S.surfaceAlt, background: `linear-gradient(145deg, ${C.bgAlt} 0%, ${C.accent} 100%)` }}>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={{ ...S.raisedButton, borderRadius: 16 }}>
                    <Camera className="w-6 h-6" weight="fill" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-black" style={{ color: C.accentText }}>TA的此刻</h2>
                    <p className="text-[11px] leading-4 mt-0.5" style={{ color: C.inkSoft }}>
                      TA会回忆最近的聊天和记忆，拍自己想要的照片。
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleShoot}
                  disabled={shooting || !configReady}
                  className="mt-3 w-full rounded-2xl py-2.5 text-sm font-black active:scale-[.98] disabled:opacity-55"
                  style={S.raisedButton}
                >
                  {shooting ? 'TA 正在拍照…' : '让TA拍照'}
                </button>
                {shooting && <p className="mt-2 text-[11px] text-center animate-pulse" style={{ color: C.inkSoft }}>{shootingStage}</p>}
                {!configReady && !shooting && <p className="mt-2 text-[11px] text-center" style={{ color: C.inkSoft }}>先去「生图设置」填写接口和 Key，才能拍照。</p>}
              </div>

              {/* 坠入爱巢：横向手风琴 + 入口 */}
              <div className="rounded-[1.6rem] p-4" style={S.surface}>
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5">
                    <Heart className="w-4 h-4" weight="fill" style={{ color: C.accentStrong }} />
                  </div>
                  <button type="button" onClick={openShowcasePicker} className="text-[10px] font-bold px-3 py-1.5 rounded-full" style={{ ...S.raisedButton, padding: '6px 10px' }}>
                    更换展示照片
                  </button>
                </div>
                {showcasePhotos.length > 0 ? (
                  <div className="flex gap-2 overflow-hidden rounded-[1.35rem] p-1" style={{ height: 190, ...S.inset }}>
                    {showcasePhotos.map((photo, index) => {
                      const expanded = safeShowcaseIndex === index;
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          aria-label={`展开第 ${index + 1} 张展示照片`}
                          onClick={() => setActiveShowcaseIndex(prev => prev === index ? null : index)}
                          className="relative rounded-[1.05rem] overflow-hidden min-w-0"
                          style={{
                            flexGrow: expanded ? 3.6 : 1,
                            flexBasis: 0,
                            transition: 'flex-grow 380ms cubic-bezier(.22,1,.36,1)',
                            boxShadow: expanded ? 'inset 3px 3px 8px rgba(158,108,113,0.26), 4px 4px 10px rgba(168,116,121,0.24)' : '3px 3px 8px rgba(168,116,121,0.26)',
                            background: C.accent,
                          }}
                        >
                          <TokenImg
                            value={photo.url}
                            alt={photo.prompt || '展示照片'}
                            loading="lazy"
                            className="w-full h-full"
                            style={{ objectFit: expanded ? 'contain' : 'cover', transition: 'object-fit 300ms ease' }}
                          />
                          {!expanded && (
                            <span className="absolute inset-x-0 bottom-0 py-1.5 text-center text-[9px] font-bold" style={{ background: 'linear-gradient(transparent, rgba(75,48,52,0.45))', color: C.highlight }}>
                              {index + 1}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-[1.35rem] px-4 py-7 text-center text-xs leading-5" style={{ ...S.inset, color: C.inkSoft }}>
                    还没有照片。<br />生成或让 TA 拍照后，近期四张会自动展示在这里。
                  </div>
                )}
                <button
                  type="button"
                  onClick={openMyLove}
                  className="mt-3 w-full rounded-2xl py-3 text-sm font-black active:scale-[.98] flex items-center justify-center gap-2"
                  style={S.accentButton}
                >
                  <Heart className="w-4 h-4" weight="fill" /> 坠入爱巢 <span className="opacity-60">›</span>
                </button>
              </div>

            </div>
          </>
        )}
      </div>

      {/* Manual generation dialog */}
      {char && (
        <ImageGenDialog
          open={showManual}
          onClose={() => setShowManual(false)}
          char={char}
          user={userProfile}
          title={`爱巢 · 生成一张我和${char.name}的照片`}
          confirmLabel="保存到爱巢"
          initialPrompt={manualPrompt}
          onConfirm={handleManualConfirm}
          onOpenSettings={() => { setShowManual(false); setShowSettings(true); }}
        />
      )}

      {/* Settings */}
      <ImageGenSettingsModal
        open={showSettings}
        onClose={() => { setShowSettings(false); refreshConfig(); }}
        onSaved={() => { refreshConfig(); addToast('生图设置已保存', 'success'); }}
      />

      {/* Showcase picker */}
      {showcasePickerOpen && char && (
        <div className="fixed inset-0 z-[280] flex items-end sm:items-center justify-center p-0 sm:p-4" style={{ background: C.overlay }} onClick={() => setShowcasePickerOpen(false)}>
          <div className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5" style={S.screen} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-base font-black" style={{ color: C.ink }}>选择入口展示照片</h2>
              <button type="button" onClick={() => setShowcasePickerOpen(false)} className="w-8 h-8 rounded-full text-lg font-bold" style={S.raisedButton}>×</button>
            </div>
            <p className="text-[11px] leading-5 mb-3" style={{ color: C.inkSoft }}>
              最多选择 4 张，显示在首页「坠入爱巢」上方的手风琴画廊里；选不满 4 张时会用近期照片自动补齐。不选任何一张时默认使用近期四张。
            </p>
            {charPhotos.length === 0 ? (
              <div className="py-8 text-center text-xs" style={{ color: C.inkSoft }}>还没有照片可以展示。</div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                {charPhotos.map(photo => {
                  const picked = showcaseDraft.has(photo.id);
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => toggleShowcaseDraft(photo.id)}
                      className="relative aspect-square rounded-[1.15rem] overflow-hidden active:scale-[.98] transition-transform"
                      style={{ ...(picked ? S.pressed : S.surfaceSoft), padding: 4, outline: picked ? `2px solid ${C.accent}` : 'none' }}
                    >
                      <TokenImg value={photo.url} alt={photo.prompt || '照片'} className="w-full h-full object-cover rounded-[.9rem]" />
                      <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center" style={{ background: picked ? C.accent : C.bg }}>
                        {picked && <Check className="w-3.5 h-3.5" weight="bold" style={{ color: C.accentText }} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="text-center text-[11px] mt-3" style={{ color: C.inkSoft }}>已选 {showcaseDraft.size} / 4 张</div>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={saveShowcase} className="flex-1 rounded-2xl py-3 text-sm font-black active:scale-[.98]" style={S.accentButton}>保存展示选择</button>
              <button type="button" onClick={resetShowcase} className="px-4 rounded-2xl py-3 text-xs font-bold" style={S.raisedButton}>默认近期四张</button>
            </div>
          </div>
        </div>
      )}

      {detailPhoto && char && (
        <PhotoDetailModal
          photo={detailPhoto}
          charName={char.name}
          onClose={() => setDetailPhotoId(null)}
          onToggleFavorite={() => handleToggleFavoriteOne(detailPhoto)}
          onDelete={() => handleDeletePhoto(detailPhoto)}
        />
      )}
    </div>
  );
};

/** 完整大图 + 照片角色与提示词文字框（首页相册与 My Love 展示界面共用） */
const PhotoDetailModal: React.FC<{
  photo: LoveNestPhoto;
  charName: string;
  onClose: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
}> = ({ photo, charName, onClose, onToggleFavorite, onDelete }) => {
  const S = LOVE_NEST_STYLES;
  const C = LOVE_NEST_COLORS;
  const sourceTitle = photo.source === 'char_photo' ? `${charName} 拍下的瞬间` : photo.source === 'imported' ? '本地图库导入' : '我生成的画面';
  const sourceLabel = photo.source === 'char_photo' ? '角色主动构思' : photo.source === 'imported' ? '本地图库导入' : '手动生成';
  const promptText = photo.prompt.trim() || (photo.originalName ? `本地导入：${photo.originalName}` : '（无）');
  return (
    <div className="fixed inset-0 z-[280] flex items-center justify-center p-4" style={{ background: C.overlayStrong }} onClick={onClose}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[1.75rem] p-4" style={{ ...S.screen, boxShadow: '10px 10px 28px rgba(75,48,52,0.28)' }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2">
          <div className="text-sm font-black" style={{ color: C.ink }}>{sourceTitle}</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full text-lg font-bold" style={S.raisedButton}>×</button>
        </div>
        <TokenImg value={photo.url} alt={photo.prompt} className="w-full max-h-[58vh] object-contain rounded-[1.25rem]" style={{ background: C.bgAlt }} />
        {photo.caption && <p className="mt-3 text-sm leading-6" style={{ color: C.title }}>“{photo.caption}”</p>}
        <div className="mt-3 rounded-2xl p-3 text-[11px] leading-5 whitespace-pre-wrap break-words" style={{ ...S.inset, color: C.inkSoft }}>
          <span className="font-bold" style={{ color: C.ink }}>角色：</span>{charName}
          <br />
          <span className="font-bold" style={{ color: C.ink }}>提示词：</span>{promptText}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px]" style={{ color: C.inkFaint }}>
          <span>{formatTime(photo.createdAt)}</span>
          <span>{sourceLabel}</span>
          <span>{photo.favorite ? '已收藏' : '未收藏'}</span>
          {photo.referenceLabels && photo.referenceLabels.length > 0 && <span>锁脸参考：{photo.referenceLabels.join('、')}</span>}
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onToggleFavorite} className="flex-1 rounded-2xl py-2.5 text-xs font-bold active:scale-[.98] flex items-center justify-center gap-1.5" style={S.accentButton}>
            <Heart className="w-4 h-4" weight={photo.favorite ? 'fill' : 'regular'} /> {photo.favorite ? '取消收藏' : '收藏'}
          </button>
          <button type="button" onClick={onDelete} className="flex-1 rounded-2xl py-2.5 text-xs font-bold active:scale-[.98] flex items-center justify-center gap-1.5" style={{ ...S.raisedButton, color: C.danger }}>
            <Trash className="w-4 h-4" weight="bold" /> 从爱巢删除
          </button>
        </div>
      </div>
    </div>
  );
};

export default LoveNestApp;
