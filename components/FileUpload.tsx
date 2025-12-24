import React, { useRef } from 'react';
import { UploadCloud, FolderArchive } from 'lucide-react';

interface FileUploadProps {
  onFilesSelected: (files: File[]) => void;
  disabled: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({ onFilesSelected, disabled }) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onFilesSelected(Array.from(e.target.files));
    }
    // Reset input so the same file can be selected again if needed
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <div className="w-full">
      <label 
        className={`flex flex-col items-center justify-center w-full h-36 border-2 border-dashed rounded-lg cursor-pointer transition-colors group
        ${disabled ? 'bg-gray-100 border-gray-300 cursor-not-allowed' : 'bg-white border-blue-300 hover:bg-blue-50 hover:border-blue-400'}`}
      >
        <div className="flex flex-col items-center justify-center pt-5 pb-6">
          <div className="flex gap-3 mb-3">
             <UploadCloud className={`w-10 h-10 ${disabled ? 'text-gray-400' : 'text-blue-500 group-hover:scale-110 transition-transform'}`} />
             {!disabled && <FolderArchive className="w-10 h-10 text-indigo-400 group-hover:scale-110 transition-transform" />}
          </div>
          <p className="mb-2 text-sm text-gray-500">
            <span className="font-semibold">点击上传</span> 图片文件夹 (ZIP) 或 多张图片
          </p>
          <p className="text-xs text-gray-400 text-center px-4">
            支持 .zip 压缩包自动解压<br/>
            支持 PNG, JPG 等常见截图格式
          </p>
        </div>
        <input 
          ref={inputRef}
          type="file" 
          className="hidden" 
          multiple 
          accept="image/*,.zip,application/zip,application/x-zip-compressed"
          onChange={handleFileChange}
          disabled={disabled}
        />
      </label>
    </div>
  );
};