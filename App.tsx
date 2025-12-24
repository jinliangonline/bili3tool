import React, { useState, useCallback, useRef } from 'react';
import { FileUpload } from './components/FileUpload';
import { IconStatus } from './components/IconStatus';
import { ProcessedImage, AnalysisResult } from './types';
import { analyzeImage } from './services/geminiService';
import { Loader2, AlertCircle, CheckCircle, Trash2, Download, PackageCheck } from 'lucide-react';
// @ts-ignore
import JSZip from 'jszip';

const CONCURRENCY_LIMIT = 5; // Process 5 images at a time

const App: React.FC = () => {
  const [items, setItems] = useState<ProcessedImage[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUnzipping, setIsUnzipping] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const isProcessingRef = useRef(false);

  // Helper to check if a file is a valid image using browser native API
  // This avoids adding corrupt files to the list
  const isValidImage = async (file: File): Promise<boolean> => {
    if (file.size === 0) return false;
    try {
      // attempt to decode header
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      return true;
    } catch {
      return false;
    }
  };

  const createProcessedImage = (file: File): ProcessedImage => ({
    id: Math.random().toString(36).substring(7),
    file,
    previewUrl: URL.createObjectURL(file),
    status: 'idle'
  });

  const handleFilesSelected = async (files: File[]) => {
    setIsUnzipping(true);
    const newItems: ProcessedImage[] = [];

    try {
      for (const file of files) {
        // Check for ZIP file types
        if (file.name.endsWith('.zip') || file.type === 'application/zip' || file.type.includes('zip')) {
          try {
            const zip = await JSZip.loadAsync(file);
            const entries: any[] = [];
            zip.forEach((relativePath: string, zipEntry: any) => {
               // Filter out Mac OS artifacts and directories
               if (!zipEntry.dir && !relativePath.startsWith('__MACOSX') && !relativePath.includes('/.')) {
                 entries.push({ path: relativePath, entry: zipEntry });
               }
            });

            // Process extraction in chunks to avoid blocking UI too much
            for (const { path, entry } of entries) {
              const lowerName = path.toLowerCase();
              if (lowerName.match(/\.(jpg|jpeg|png|webp|bmp|heic)$/)) {
                 try {
                   const blob = await entry.async('blob');
                   // Create a File object
                   const fileName = path.split('/').pop() || path;
                   const extractedFile = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
                   
                   // Validate integrity before adding
                   if (await isValidImage(extractedFile)) {
                     newItems.push(createProcessedImage(extractedFile));
                   }
                 } catch (e) {
                   console.warn(`Skipping corrupt file in zip: ${path}`);
                 }
              }
            }
          } catch (e) {
            console.error("Unzip error:", e);
            alert(`解压文件 ${file.name} 失败，可能是文件过大或格式错误。`);
          }
        } else if (file.type.startsWith('image/')) {
          // Regular image file
          if (await isValidImage(file)) {
             newItems.push(createProcessedImage(file));
          }
        }
      }
      
      setItems(prev => [...prev, ...newItems]);
    } finally {
      setIsUnzipping(false);
    }
  };

  const processItem = async (item: ProcessedImage) => {
    // Optimistically update status to processing
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: 'processing' } : i));

    try {
      const resultParts = await analyzeImage(item.file);
      const isAllSelected = resultParts.isLikeActive && resultParts.isCoinActive && resultParts.isFavoriteActive;
      
      const fullResult: AnalysisResult = {
        ...resultParts,
        fileName: item.file.name,
        isAllSelected: isAllSelected
      };

      if (isAllSelected) {
          // Keep it
          setItems(prev => prev.map(i => i.id === item.id ? { 
              ...i, 
              status: 'completed', 
              result: fullResult 
          } : i));
      } else {
          // Discard
          URL.revokeObjectURL(item.previewUrl);
          setItems(prev => prev.filter(i => i.id !== item.id));
      }
    } catch (err) {
      setItems(prev => prev.map(i => i.id === item.id ? { 
        ...i, 
        status: 'error' 
      } : i));
    }
  };

  const processImages = useCallback(async () => {
    const idleItems = items.filter(item => item.status === 'idle');
    if (idleItems.length === 0) return;

    setIsProcessing(true);
    isProcessingRef.current = true;
    
    // We count total operations we intend to do
    const totalToProcess = idleItems.length;
    let completedCount = 0;
    setProgress({ current: 0, total: totalToProcess });

    // Concurrency Control
    const queue = [...idleItems];
    const activePromises = new Set<Promise<void>>();

    for (const item of queue) {
      if (!isProcessingRef.current) break; // Allow stopping? (Implementation choice: currently runs until done)

      // Create a promise for this item
      const p = processItem(item).then(() => {
        completedCount++;
        setProgress(prev => ({ ...prev, current: completedCount }));
        activePromises.delete(p);
      });

      activePromises.add(p);

      // If we reached the limit, wait for at least one to finish
      if (activePromises.size >= CONCURRENCY_LIMIT) {
        await Promise.race(activePromises);
      }
    }

    // Wait for remaining
    await Promise.all(activePromises);

    setIsProcessing(false);
    isProcessingRef.current = false;
  }, [items]);

  const clearAll = () => {
    if (window.confirm("确定要清空所有结果吗？")) {
      items.forEach(i => URL.revokeObjectURL(i.previewUrl));
      setItems([]);
    }
  };

  const handleDownloadResult = async () => {
    const completedItems = items.filter(item => item.status === 'completed' && item.result);
    
    if (completedItems.length === 0) {
      alert("当前列表中没有可下载的数据。");
      return;
    }

    const zip = new JSZip();
    const folder = zip.folder("保留的图片");
    const nameCounts: Record<string, number> = {};

    completedItems.forEach(item => {
      const r = item.result!;
      
      // Sanitize title to be safe for filenames
      let safeTitle = r.extractedTitle.replace(/[\\/:*?"<>|]/g, '_').trim();
      if (!safeTitle) safeTitle = "无标题";

      // Get original extension
      const originalExt = item.file.name.split('.').pop() || 'jpg';
      
      // Construct new filename: Title.ext
      let newFileName = `${safeTitle}.${originalExt}`;

      // Handle duplicate names
      if (nameCounts[newFileName]) {
        nameCounts[newFileName]++;
        const namePart = safeTitle;
        const extPart = originalExt;
        newFileName = `${namePart}_${nameCounts[newFileName]}.${extPart}`;
      } else {
        nameCounts[newFileName] = 1;
      }

      // Add to zip
      folder.file(newFileName, item.file);
    });

    try {
      const content = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = url;
      link.download = `分析结果_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Failed to generate zip", e);
      alert("打包下载失败，请重试");
    }
  };

  const stats = {
    total: items.length, // This is now the "Remaining" count
    completed: items.filter(i => i.status === 'completed').length
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-800 font-sans">
      <div className="max-w-6xl mx-auto p-4 md:p-8">
        
        {/* Header */}
        <header className="mb-8 text-center md:text-left">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">B站三连状态识别器</h1>
          <p className="text-gray-600">
            上传文件夹或ZIP压缩包（支持超大量图片）。AI 将并发识别并保留 
            <span className="font-semibold text-pink-500 mx-1">已三连</span>
            的图片。
            <br />
            自动过滤损坏文件。结果将自动按识别到的标题重命名，并打包供您下载。
          </p>
        </header>

        {/* Controls Area */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-8">
          <div className="flex flex-col md:flex-row gap-6 items-start md:items-center">
            <div className="flex-1 w-full">
               <FileUpload onFilesSelected={handleFilesSelected} disabled={isProcessing || isUnzipping} />
               {isUnzipping && (
                 <p className="text-sm text-blue-600 mt-2 flex items-center gap-2">
                   <Loader2 className="w-4 h-4 animate-spin" />
                   正在解压并验证图片完整性...
                 </p>
               )}
            </div>
            
            <div className="flex flex-col gap-3 w-full md:w-auto min-w-[200px]">
              <div className="bg-gray-100 rounded-lg p-3 text-sm">
                <div className="flex justify-between mb-1">
                  <span>当前列表总数：</span>
                  <span className="font-medium">{stats.total}</span>
                </div>
                <div className="flex justify-between mb-1">
                  <span>已保留 (合格)：</span>
                  <span className="font-medium text-green-600">{stats.completed}</span>
                </div>
              </div>
              
              <button
                onClick={processImages}
                disabled={isProcessing || isUnzipping || items.some(i => i.status === 'processing') || items.every(i => i.status === 'completed' || i.status === 'error')}
                className={`w-full py-3 px-4 rounded-lg font-semibold flex items-center justify-center gap-2 transition-all
                  ${isProcessing 
                    ? 'bg-blue-100 text-blue-700 cursor-wait' 
                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-md hover:shadow-lg disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none'
                  }`}
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    正在处理 ({Math.round((progress.current / progress.total) * 100 || 0)}%)
                  </>
                ) : (
                  <>
                    开始分析
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Results Area */}
        {items.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            {/* Toolbar */}
            <div className="p-4 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4 bg-gray-50/50">
              <div className="text-sm text-gray-500 font-medium">
                分析结果 (自动重命名预览)
              </div>

              <div className="flex items-center gap-2">
                <button 
                  onClick={handleDownloadResult}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm flex items-center gap-2 px-4 py-2 rounded-md transition-colors font-medium shadow-sm hover:shadow"
                >
                  <PackageCheck className="w-4 h-4" />
                  打包下载合格图片 (ZIP)
                </button>
                <div className="h-4 w-px bg-gray-300 mx-2"></div>
                <button 
                  onClick={clearAll}
                  className="text-red-500 hover:text-red-700 text-sm flex items-center gap-1 px-3 py-1.5 hover:bg-red-50 rounded-md transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  清空
                </button>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider border-b border-gray-200">
                    <th className="p-4 w-24">预览</th>
                    <th className="p-4">原文件名 / 识别重命名</th>
                    <th className="p-4 text-center">点赞</th>
                    <th className="p-4 text-center">投币</th>
                    <th className="p-4 text-center">收藏</th>
                    <th className="p-4 text-right">结果</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-gray-50/80 transition-colors">
                      <td className="p-4">
                        <div className="w-16 h-16 rounded-md overflow-hidden border border-gray-200 bg-gray-100 relative group">
                          <img 
                            src={item.previewUrl} 
                            alt="preview" 
                            className="w-full h-full object-cover" 
                          />
                        </div>
                      </td>
                      <td className="p-4">
                        {item.status === 'processing' ? (
                          <div className="flex items-center text-blue-500 gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> 正在分析...
                          </div>
                        ) : item.status === 'error' ? (
                          <span className="text-red-500 text-sm flex items-center gap-1">
                            <AlertCircle className="w-4 h-4" /> 分析失败
                          </span>
                        ) : (
                          <div>
                             {item.result ? (
                                <>
                                  <p className="font-semibold text-indigo-700 line-clamp-1 flex items-center gap-1">
                                    <span className="bg-indigo-50 px-1.5 py-0.5 rounded text-xs border border-indigo-100 text-indigo-500 font-normal">重命名</span>
                                    {item.result.extractedTitle}
                                  </p>
                                  <p className="text-xs text-gray-400 mt-1 line-through">{item.file.name}</p>
                                </>
                             ) : (
                               <p className="text-sm text-gray-600">{item.file.name}</p>
                             )}
                          </div>
                        )}
                      </td>
                      
                      <td className="p-4 text-center">
                        {item.result && <IconStatus type="like" isActive={item.result.isLikeActive} />}
                      </td>
                      <td className="p-4 text-center">
                        {item.result && <IconStatus type="coin" isActive={item.result.isCoinActive} />}
                      </td>
                      <td className="p-4 text-center">
                        {item.result && <IconStatus type="favorite" isActive={item.result.isFavoriteActive} />}
                      </td>
                      
                      <td className="p-4 text-right">
                        {item.result ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-green-100 text-green-700 border border-green-200">
                            <CheckCircle className="w-3.5 h-3.5" />
                            保留
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;