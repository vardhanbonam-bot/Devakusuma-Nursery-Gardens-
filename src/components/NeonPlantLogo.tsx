import React from "react";

interface NeonPlantLogoProps {
  className?: string;
}

export default function NeonPlantLogo({ className = "w-12 h-12" }: NeonPlantLogoProps) {
  return (
    <div className={`relative flex items-center justify-center shrink-0 ${className}`} id="neon-plant-logo">
      {/* Symmetrical glowing neon ambient backdrops for 3D light leakage */}
      {/* Left side glow (Lime/Light Green) */}
      <div className="absolute inset-1 rounded-full bg-emerald-400/10 blur-[10px] pointer-events-none" />
      {/* Right side glow (Dark Jade/Forest) */}
      <div className="absolute inset-2 rounded-full bg-emerald-950/20 blur-[12px] pointer-events-none" />
      {/* Center stem glow (Warm amber/brown backlight) */}
      <div className="absolute inset-3 rounded-full bg-amber-600/5 blur-[16px] pointer-events-none" />

      <svg
        className="w-full h-full drop-shadow-[0_6px_12px_rgba(0,0,0,0.8)] drop-shadow-[0_0_15px_rgba(52,211,153,0.35)] transition-all duration-500 hover:scale-110"
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Black/Obsidian 3D Base Gradients (The "Black") */}
          <radialGradient id="obsidian-depth" cx="50%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#151A16" />
            <stop offset="70%" stopColor="#080A08" />
            <stop offset="100%" stopColor="#010201" />
          </radialGradient>
          
          <linearGradient id="metallic-rim" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4B584E" />
            <stop offset="30%" stopColor="#171C18" />
            <stop offset="70%" stopColor="#060806" />
            <stop offset="100%" stopColor="#333C35" />
          </linearGradient>

          {/* Left/Right Split-Circle Background Gradients (matching reference image) */}
          <radialGradient id="left-glow-split" cx="30%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="right-glow-split" cx="70%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#064E3B" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#064E3B" stopOpacity="0" />
          </radialGradient>

          {/* Neon Brown/Amber for Trunk and Pots (The "Brown") */}
          <linearGradient id="neon-brown-trunk" x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#451A03" /> {/* Mahogany roots */}
            <stop offset="50%" stopColor="#92400E" /> {/* Glowing copper stem */}
            <stop offset="100%" stopColor="#D97706" /> {/* Golden amber crown */}
          </linearGradient>

          <linearGradient id="neon-brown-pot" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#78350F" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>

          {/* Neon Green/Emerald Gradients for leaves matching the double-line contours (The "Green") */}
          <linearGradient id="neon-green-left" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>

          <linearGradient id="neon-green-right" x1="100%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="100%" stopColor="#6EE7B7" />
          </linearGradient>

          {/* Glass Reflection Highlight */}
          <linearGradient id="glass-reflection" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
            <stop offset="40%" stopColor="#FFFFFF" stopOpacity="0.02" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          {/* Heavy neon glowing filters */}
          <filter id="neon-glow-heavy" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="1.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          
          <filter id="neon-glow-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="0.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          {/* Element depth shadow for 3D realism */}
          <filter id="shadow-depth" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="2" stdDeviation="1.5" floodColor="#000" floodOpacity="0.9" />
          </filter>
        </defs>

        {/* --- 3D SIGN BADGE BASE --- */}
        {/* Outer Beveled Frame */}
        <circle cx="32" cy="32" r="30" fill="url(#metallic-rim)" />
        
        {/* Deep Obsidian Face Plate (The "Black") */}
        <circle cx="32" cy="32" r="28.2" fill="url(#obsidian-depth)" />

        {/* --- SPLIT-CIRCLE BACKGROUND GLOW (Light Green Left, Dark Green Right) --- */}
        {/* Left Semi-Circle Glow */}
        <path d="M 32 3.8 A 28.2 28.2 0 0 0 32 60.2 Z" fill="url(#left-glow-split)" />
        {/* Right Semi-Circle Glow */}
        <path d="M 32 3.8 A 28.2 28.2 0 0 1 32 60.2 Z" fill="url(#right-glow-split)" />

        {/* Dynamic inner hairline grid */}
        <circle 
          cx="32" 
          cy="32" 
          r="26.8" 
          stroke="#10B981" 
          strokeWidth="0.6" 
          strokeOpacity="0.15" 
          filter="url(#neon-glow-soft)" 
        />

        {/* --- THE REAL PLANT LOGO ARCHITECTURE (MATCHING THE OUTLINE) --- */}
        <g filter="url(#shadow-depth)">
          
          {/* 1. Geometric Trapezoidal Pot (Color: Neon Brown/Copper Outline with obsidian body) */}
          <path 
            d="M 27 52 L 37 52 L 39 44 L 25 44 Z" 
            fill="#090B09" 
            stroke="url(#neon-brown-pot)" 
            strokeWidth="1.5" 
            strokeLinejoin="round"
            filter="url(#neon-glow-soft)"
          />
          {/* Pot lip glow highlight */}
          <line 
            x1="24.2" y1="44" x2="39.8" y2="44" 
            stroke="#F59E0B" 
            strokeWidth="1.2" 
            strokeLinecap="round"
            filter="url(#neon-glow-heavy)" 
          />

          {/* 2. Central Braided winding stem (Brown/Amber Base growing into green lights) */}
          {/* S-curved central winding stem braid */}
          <path
            d="M 32 44 C 32 38, 29 36, 32 30 C 35 24, 29 22, 32 14"
            stroke="url(#neon-brown-trunk)"
            strokeWidth="2.2"
            strokeLinecap="round"
            filter="url(#neon-glow-heavy)"
          />
          <path
            d="M 32 44 C 32 38, 35 36, 32 30 C 29 24, 35 22, 32 14"
            stroke="url(#neon-green-left)"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeOpacity="0.8"
            filter="url(#neon-glow-soft)"
          />

          {/* 3. The 7 Leaves with the exact elegant hollowed double-line ribbon shape from your outline */}
          
          {/* --- BOTTOM LEAF PAIR (Small, right above the pot) --- */}
          {/* Left Bottom Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 31 41 C 26 41, 23 37, 24 34 C 27 34, 30 38, 31 41 Z" 
              fill="url(#neon-green-left)" fillOpacity="0.12" 
              stroke="url(#neon-green-left)" strokeWidth="1.4" 
              strokeLinejoin="round" 
            />
            {/* Inner vein/contour detail to match outline */}
            <path 
              d="M 29.5 39.5 C 26.5 39.5, 25 37.5, 25.5 35.5 C 27 35.5, 29 37.5, 29.5 39.5 Z" 
              stroke="#A7F3D0" strokeWidth="0.8" strokeOpacity="0.9" 
            />
          </g>
          
          {/* Right Bottom Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 33 41 C 38 41, 41 37, 40 34 C 37 34, 34 38, 33 41 Z" 
              fill="url(#neon-green-right)" fillOpacity="0.12" 
              stroke="url(#neon-green-right)" strokeWidth="1.4" 
              strokeLinejoin="round" 
            />
            {/* Inner vein/contour detail */}
            <path 
              d="M 34.5 39.5 C 37.5 39.5, 39 37.5, 38.5 35.5 C 37 35.5, 35 37.5, 34.5 39.5 Z" 
              stroke="#A7F3D0" strokeWidth="0.8" strokeOpacity="0.9" 
            />
          </g>


          {/* --- MIDDLE LEAF PAIR (Larger, beautifully curved outwards) --- */}
          {/* Left Middle Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 31 31 C 24 32, 19 28, 20 23 C 24 23, 29 27, 31 31 Z" 
              fill="url(#neon-green-left)" fillOpacity="0.15" 
              stroke="url(#neon-green-left)" strokeWidth="1.6" 
              strokeLinejoin="round" 
            />
            {/* Inner contour loop */}
            <path 
              d="M 29 29 C 24.5 29.5, 21.5 27, 22 24.5 C 24.5 24.5, 27.5 27, 29 29 Z" 
              stroke="#6EE7B7" strokeWidth="0.9" 
            />
          </g>

          {/* Right Middle Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 33 31 C 40 32, 45 28, 44 23 C 40 23, 35 27, 33 31 Z" 
              fill="url(#neon-green-right)" fillOpacity="0.15" 
              stroke="url(#neon-green-right)" strokeWidth="1.6" 
              strokeLinejoin="round" 
            />
            {/* Inner contour loop */}
            <path 
              d="M 35 29 C 39.5 29.5, 42.5 27, 42 24.5 C 39.5 24.5, 36.5 27, 35 29 Z" 
              stroke="#6EE7B7" strokeWidth="0.9" 
            />
          </g>


          {/* --- UPPER-MIDDLE LEAF PAIR (Flowing gracefully upwards) --- */}
          {/* Left Upper Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 31 21 C 24 21.5, 20 16.5, 22 11.5 C 25.5 12.5, 29 17.5, 31 21 Z" 
              fill="url(#neon-green-left)" fillOpacity="0.15" 
              stroke="url(#neon-green-left)" strokeWidth="1.6" 
              strokeLinejoin="round" 
            />
            {/* Inner contour loop */}
            <path 
              d="M 29 19 C 24.5 19.2, 22 16, 23 13 C 25.5 13.5, 27.8 17, 29 19 Z" 
              stroke="#34D399" strokeWidth="0.9" 
            />
          </g>

          {/* Right Upper Leaf */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 33 21 C 40 21.5, 44 16.5, 42 11.5 C 38.5 12.5, 35 17.5, 33 21 Z" 
              fill="url(#neon-green-right)" fillOpacity="0.15" 
              stroke="url(#neon-green-right)" strokeWidth="1.6" 
              strokeLinejoin="round" 
            />
            {/* Inner contour loop */}
            <path 
              d="M 35 19 C 39.5 19.2, 42 16, 41 13 C 38.5 13.5, 36.2 17, 35 19 Z" 
              stroke="#34D399" strokeWidth="0.9" 
            />
          </g>


          {/* --- TOP-MOST SINGLE CROWNING LEAF (Pointing vertically upwards) --- */}
          <g filter="url(#neon-glow-heavy)">
            <path 
              d="M 32 14 C 29.5 11, 29.5 7, 32 4 C 34.5 7, 34.5 11, 32 14 Z" 
              fill="url(#neon-green-left)" fillOpacity="0.2" 
              stroke="url(#neon-green-left)" strokeWidth="1.8" 
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Inner elegant central contour loop */}
            <path 
              d="M 32 11.5 C 30.5 9.5, 30.5 7, 32 5 C 33.5 7, 33.5 9.5, 32 11.5 Z" 
              stroke="#A7F3D0" strokeWidth="1.0" 
            />
          </g>

        </g>

        {/* 3D Curved Glass Cover Reflections */}
        <path 
          d="M 5 20 C 7 10, 16 4, 32 4 C 48 4, 57 10, 59 20 C 51 12, 42 8, 32 8 C 22 8, 13 12, 5 20 Z" 
          fill="url(#glass-reflection)" 
        />

        {/* Floating atmospheric neon spore particles */}
        <circle cx="16" cy="18" r="0.5" fill="#6EE7B7" className="animate-pulse" />
        <circle cx="48" cy="18" r="0.4" fill="#FBBF24" />
        <circle cx="21" cy="8" r="0.6" fill="#FBBF24" className="animate-ping" style={{ transformOrigin: "21px 8px", animationDuration: "3s" }} />
        <circle cx="43" cy="8" r="0.5" fill="#10B981" />
      </svg>
    </div>
  );
}
