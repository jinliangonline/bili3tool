import React from 'react';
import { CheckCircle2, XCircle, ThumbsUp, Coins, Star } from 'lucide-react';

interface IconStatusProps {
  type: 'like' | 'coin' | 'favorite';
  isActive: boolean;
}

export const IconStatus: React.FC<IconStatusProps> = ({ type, isActive }) => {
  let Icon = ThumbsUp;
  let label = "点赞";

  if (type === 'coin') {
    Icon = Coins;
    label = "投币";
  } else if (type === 'favorite') {
    Icon = Star;
    label = "收藏";
  }

  return (
    <div className={`flex items-center space-x-2 px-3 py-1.5 rounded-full border ${isActive ? 'bg-pink-50 border-pink-200 text-pink-700' : 'bg-gray-50 border-gray-200 text-gray-500'}`}>
      <Icon className={`w-4 h-4 ${isActive ? 'fill-pink-500 stroke-pink-600' : 'stroke-gray-400'}`} />
      <span className="text-sm font-medium">{label}</span>
      {isActive ? (
        <CheckCircle2 className="w-4 h-4 text-green-500 ml-1" />
      ) : (
        <XCircle className="w-4 h-4 text-gray-300 ml-1" />
      )}
    </div>
  );
};