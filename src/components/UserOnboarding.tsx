import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ChevronRight, 
  ChevronLeft, 
  X, 
  Sparkles, 
  Scissors, 
  LayoutDashboard, 
  Package, 
  Database,
  CheckCircle2,
  Lightbulb
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface Step {
  title: string;
  description: string;
  targetId?: string;
  position?: 'top' | 'bottom' | 'left' | 'right' | 'center';
  icon: React.ReactNode;
  advantage?: string;
}

interface HighlightStyle {
  top?: number;
  left?: number;
  width?: number;
  height?: number;
  opacity?: number;
}

const steps: Step[] = [
  {
    title: "欢迎使用型材优化销料管理系统",
    description: "这是一款专为门窗、幕墙及钢结构行业设计的智能化型材优化解决方案。我们将带您快速了解核心功能。",
    position: "center",
    icon: <Sparkles className="w-8 h-8 text-primary" />,
    advantage: "优势：比传统手工计算提升 20% 以上的材料利用率，极速生成排料方案。"
  },
  {
    title: "双重模式：工程与优化",
    description: "系统分为‘工程管理’和‘核心优化’两个板块。工程模式负责材料采购与项目信息，优化模式负责具体的切割算法。",
    targetId: "mode-switcher",
    position: "bottom",
    icon: <LayoutDashboard className="w-8 h-8 text-blue-500" />,
    advantage: "优势：业务逻辑与计算逻辑分离，既能管好项目，又能优好数据。"
  },
  {
    title: "智能数据录入",
    description: "在‘下料数据’和‘库存数据’中快速录入或通过 Excel 批量导入您的需求。系统支持多种型号、颜色及规格管理。",
    targetId: "optimization-tabs-list",
    position: "bottom",
    icon: <Package className="w-8 h-8 text-orange-500" />,
    advantage: "优势：支持千万级数据处理，自动识别型号冲突，确保源头数据准确。"
  },
  {
    title: "定尺方案与算法设置",
    description: "您可以预设多种定尺规格，配合系统专利级的 FFD 优化算法，以及精准的锯缝、修边预留设置。",
    targetId: "fixed-length-tab",
    position: "bottom",
    icon: <Scissors className="w-8 h-8 text-purple-500" />,
    advantage: "优势：精细化参数控制（锯缝、修边、模数），贴合工厂实际加工工艺。"
  },
  {
    title: "一键执行：AI 智能顾问",
    description: "这是我们的核心特色。除了传统的数学优化，AI 顾问会站在全局角度分析数据，为您提供定尺建议、余料管理对策。",
    targetId: "ai-advisor-tab-trigger",
    position: "left",
    icon: <Lightbulb className="w-8 h-8 text-yellow-500" />,
    advantage: "优势：基于 Gemini 大模型的深度分析，不仅仅是排料，更是决策辅助。"
  },
  {
    title: "多维度结果报告",
    description: "优化完成后，您可以查看详细的套裁图纸、标签信息及多维度的统计汇总，支持一键导出 CSV、JSON、WCE 等格式。",
    targetId: "results-tab-trigger",
    position: "left",
    icon: <Database className="w-8 h-8 text-green-500" />,
    advantage: "优势：方案可视化，数据可回溯，完美对接 ERP 系统及自动化切割锯。"
  }
];

export function UserOnboarding() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [highlightStyle, setHighlightStyle] = useState<HighlightStyle>({ opacity: 0 });

  useEffect(() => {
    try {
      // 1. 如果在 iframe 预览中（AI Studio 的预览环境是 window.self !== window.top），避免主动弹窗打扰用户
      if (window.self !== window.top) {
        setIsOpen(false);
        return;
      }
      
      const hasSeenOnboarding = localStorage.getItem('has_seen_onboarding_v1');
      if (!hasSeenOnboarding) {
        setIsOpen(true);
      }
    } catch (e) {
      console.warn("Storage access denied or failed in sandbox:", e);
      setIsOpen(false); // 异常情况下默认为不弹窗，保护开发和预览体验
    }
  }, []);

  useEffect(() => {
    if (isOpen && steps[currentStep].targetId) {
      const element = document.getElementById(steps[currentStep].targetId!);
      if (element) {
        const rect = element.getBoundingClientRect();
        setHighlightStyle({
          top: rect.top - 8,
          left: rect.left - 8,
          width: rect.width + 16,
          height: rect.height + 16,
          opacity: 1
        });
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        setHighlightStyle({ opacity: 0 });
      }
    } else {
      setHighlightStyle({ opacity: 0 });
    }
  }, [currentStep, isOpen]);

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      handleClose();
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    try {
      localStorage.setItem('has_seen_onboarding_v1', 'true');
    } catch (e) {
      console.warn("Failed to set onboarding state in storage:", e);
    }
  };

  const handleStartTour = () => {
    setIsOpen(true);
    setCurrentStep(0);
  };

  if (!isOpen) return (
    <Button 
      variant="outline" 
      size="sm" 
      onClick={() => setIsOpen(true)}
      className="fixed bottom-4 right-4 rounded-full shadow-lg bg-background/80 backdrop-blur border-primary/20 hover:border-primary/50 gap-2 z-50 px-4"
    >
      <Sparkles className="w-4 h-4 text-primary" />
      <span>功能说明</span>
    </Button>
  );

  const step = steps[currentStep];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center pointer-events-none">
      {/* Overlay */}
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px] pointer-events-auto"
        onClick={handleClose}
      />

      {/* Highlight Hole effect (simulated with shadow or SVG masks if needed, simple approach here) */}
      <AnimatePresence>
        {highlightStyle.opacity === 1 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ 
              top: highlightStyle.top,
              left: highlightStyle.left,
              width: highlightStyle.width,
              height: highlightStyle.height,
              opacity: 1, 
              scale: 1 
            }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="absolute rounded-lg border-2 border-primary shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] z-[101] pointer-events-none transition-all duration-300"
          />
        )}
      </AnimatePresence>

      {/* Popover */}
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="relative z-[102] w-full max-w-md pointer-events-auto px-4"
      >
        <Card className="border-none shadow-2xl bg-background/95 backdrop-blur overflow-hidden">
          <div className="h-1 bg-primary/10 w-full">
            <motion.div 
              className="h-full bg-primary"
              initial={{ width: 0 }}
              animate={{ width: `${((currentStep + 1) / steps.length) * 100}%` }}
            />
          </div>
          <CardContent className="p-6">
            <div className="flex justify-between items-start mb-4">
              <div className="bg-primary/10 p-3 rounded-xl">
                {step.icon}
              </div>
              <Button variant="ghost" size="icon" onClick={handleClose} className="rounded-full -mr-2">
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="text-xl font-bold tracking-tight mb-2">{step.title}</h3>
                <p className="text-muted-foreground leading-relaxed">
                  {step.description}
                </p>
              </div>

              {step.advantage && (
                <div className="bg-primary/5 border border-primary/10 rounded-lg p-3 flex gap-3 items-start">
                  <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <p className="text-sm font-medium text-primary">
                    {step.advantage}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-4">
                <div className="flex gap-1">
                  {steps.map((_, i) => (
                    <div 
                      key={i} 
                      className={cn(
                        "h-1.5 rounded-full transition-all duration-300",
                        i === currentStep ? "w-6 bg-primary" : "w-1.5 bg-muted"
                      )}
                    />
                  ))}
                </div>

                <div className="flex gap-2">
                  {currentStep > 0 && (
                    <Button variant="outline" size="sm" onClick={handlePrev} className="gap-1">
                      <ChevronLeft className="w-4 h-4" />
                      上一步
                    </Button>
                  )}
                  <Button size="sm" onClick={handleNext} className="gap-1 px-6">
                    {currentStep === steps.length - 1 ? "开启新体验" : (
                      <>
                        下一步
                        <ChevronRight className="w-4 h-4" />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  );
}
