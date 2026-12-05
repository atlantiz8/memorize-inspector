import React, { useState, useEffect } from 'react';
import ReactCrop from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import {
  X,
  Check,
  Wand2,
  Maximize2,
  RotateCw,
  Crop as CropIcon,
} from 'lucide-react';

export default function PhotoCropModal({
  photo,
  pageNumber,
  onApplyCrop,
  onRotate90,
  onClose,
}) {
  const [draftCrop, setDraftCrop] = useState(
    () => photo?.crop || { unit: '%', x: 0, y: 0, width: 100, height: 100 }
  );
  const [rotating, setRotating] = useState(false);

  useEffect(() => {
    if (photo?.crop) {
      setDraftCrop(photo.crop);
    }
  }, [photo?.baseUrl, photo?.crop]);

  if (!photo) return null;

  const handleRotate = async () => {
    setRotating(true);
    try {
      await onRotate90?.(photo.id);
    } finally {
      setRotating(false);
    }
  };

  const handleAutoSnap = () => {
    if (photo.suggestedCrop) {
      setDraftCrop({ ...photo.suggestedCrop });
    }
  };

  const handleSelectFull = () => {
    setDraftCrop({ unit: '%', x: 0, y: 0, width: 100, height: 100 });
  };

  const handleConfirm = () => {
    const validCrop =
      draftCrop && draftCrop.width >= 5 && draftCrop.height >= 5
        ? { ...draftCrop, unit: '%' }
        : { unit: '%', x: 0, y: 0, width: 100, height: 100 };
    onApplyCrop?.(photo.id, validCrop);
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5">
      <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[94vh] flex flex-col overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CropIcon className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                裁剪第 {pageNumber} 页 · 只框选要背诵的正文
              </h3>
              <p className="text-[11px] sm:text-xs text-stone-500">
                拖动绿框边缘可把课本旁批、生词解释、页眉或习题框在外面，避免混入课文！
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Preset Toolbar */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoSnap}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" /> 智能框选正文
            </button>

            <button
              type="button"
              onClick={handleSelectFull}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" /> 选整页
            </button>

            <button
              type="button"
              disabled={rotating}
              onClick={handleRotate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition cursor-pointer disabled:opacity-50"
            >
              <RotateCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} /> 旋转 90°
            </button>
          </div>

          <span className="text-slate-400 hidden sm:inline">
            绿框内为识别区域 · 框外杂讯不会送入 OCR
          </span>
        </div>

        {/* Interactive Touch Crop Canvas */}
        <div className="flex-1 overflow-auto bg-stone-900/95 flex items-center justify-center p-3 sm:p-5">
          <ReactCrop
            crop={draftCrop}
            onChange={(_, percentCrop) => setDraftCrop(percentCrop)}
            minWidth={24}
            minHeight={24}
            keepSelection
            className="max-h-[62vh]"
          >
            <img
              src={photo.baseUrl}
              alt={`第 ${pageNumber} 页原图裁剪`}
              className="max-h-[62vh] w-auto object-contain select-none"
              draggable={false}
            />
          </ReactCrop>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium bg-white border border-stone-200 hover:bg-stone-100 text-slate-700 cursor-pointer"
          >
            取消
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer"
          >
            <Check className="w-4 h-4" /> 确认裁剪范围
          </button>
        </div>
      </div>
    </div>
  );
}
