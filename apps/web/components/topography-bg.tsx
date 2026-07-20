import { FC } from "react";

export const TopographyBackground: FC = () => {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-[0.04] dark:opacity-[0.02] select-none z-0">
      <svg
        className="w-full h-full text-foreground"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 800 800"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M-50,150 C100,50 250,200 400,100 C550,0 700,150 850,50"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M-50,200 C110,100 260,250 410,150 C560,50 710,200 860,100"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M-50,250 C120,150 270,300 420,200 C570,100 720,250 870,150"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M-50,300 C130,200 280,350 430,250 C580,150 730,300 880,200"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        
        <path
          d="M-50,550 C150,450 300,600 450,500 C600,400 750,550 950,450"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M-50,600 C160,500 310,650 460,550 C610,450 760,600 960,500"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M-50,650 C170,550 320,700 470,600 C620,500 770,650 970,550"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
        
        <path
          d="M600,600 C650,550 750,580 800,530 C850,480 820,380 880,320"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <path
          d="M630,630 C680,580 780,610 830,560 C880,510 850,410 910,350"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <path
          d="M660,660 C710,610 810,640 860,590 C910,540 880,440 940,380"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
};
