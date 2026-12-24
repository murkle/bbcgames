ENTRY BootStart
ORG &0900
; =============================================================================
; Galactic Firebird V2 (BBC Micro, Mike Chalk / Kansas City Systems, 1983)
; Reconstructed source for BBC 6502 Web Assembler v2.0+
; =============================================================================
;
; ORIGINAL DISC CONTENTS (DiscA08-GalacticFirebirdV2.ssd)
; -------------------------------------------------------
;   $.!BOOT  : *BASIC / PAGE=&1900 / *FX21 / CLOSE#0:CHAIN "K"
;   $.K      : MODE 7 title, instructions & Keyboard/Joystick prompt (sets ?&80)
;   $.FBIRD1 : Load &0900, 1024 bytes (&0900-&0CFF) - Player/Laser/Collision code
;   $.FBIRD2 : Load &1D00, Exec &4000, 9216 bytes (&1D00-&40FF)
;              &4000 stub did *TAPE, moved &1D00-&3FFF -> &0D00-&2FFF,
;              set PAGE=&0E00, queued OLD + RUN, and executed BRK.
;
; RUNTIME MEMORY MAP (MULTI-ORG SPARSE SEGMENTS)
; ----------------------------------------------
;   Segment 1 (&0900-&1579): FBIRD1 (&0900-&0CFF), player/laser workspace (&0D00-&0DFF),
;                            and embedded BBC BASIC II game controller (&0E00-&1579).
;   Gap       (&157A-&18FF): BBC BASIC variable/array heap (DIM N$(10),A$(10)).
;   Segment 2 (&1900-&2FFF): Main 6502 game engine, AI, HUD, sound & sprites.
;                            (&2FC0-&2FFF left clear for BASIC stack below HIMEM=&3000.)
;   Segment 3 (&3000-&30xx): Disposable one-shot bootstrap (in MODE 2 screen RAM).
;
; CONTROLS
; --------
;   Keyboard : Z (Left), X (Right), RETURN to fire laser
;   Joystick : Channel 1 X-axis to move, Fire button to fire laser
;
; BBC BASIC LOADER SETUP (consumed only by Save boot disk... / Run in jsbeeb)
; ---------------------------------------------------------------------------
; *TAPE is mandatory: Segment 1 occupies &0900-&1579, overlapping Acorn DFS
; workspace (&0E00-&18FF). Switching to *TAPE releases DFS before relocation.
; @basic *FX200,3
; @basic *TAPE
; @basic VDU 23;8202;0;0;0;
; @basic VDU 31,0,1,148
; @basic PRINT "//////////////////////////////////////";
; @basic VDU 31,6,2,141,131
; @basic PRINT "GALACTIC FIREBIRD";
; @basic VDU 31,6,3,141,131
; @basic PRINT "GALACTIC FIREBIRD";
; @basic VDU 31,27,5,140,135
; @basic PRINT "MIKE CHALK";
; @basic VDU 31,29,6,140,135
; @basic PRINT "(C) 1983";
; @basic VDU 31,17,9,134
; @basic PRINT "KANSAS CITY SYSTEMS";
; @basic VDU 31,0,18,145
; @basic PRINT "||||||||||||||||||||||||||||||||||||||";
; @basic VDU 31,2,20
; @basic PRINT "USE JOYSTICK OR Z / X KEYS TO MOVE";
; @basic VDU 31,2,21
; @basic PRINT "AND RETURN TO FIRE LASER";
; @basic VDU 31,5,23
; @basic PRINT "FOR KEYBOARD CONTROL PRESS ";
; @basic VDU 136
; @basic PRINT "K";
; @basic VDU 31,5,24
; @basic PRINT "FOR JOYSTICK CONTROL PRESS ";
; @basic VDU 136
; @basic PRINT "J";

; =============================================================================
; BBC MOS ENTRY POINTS, BASIC SYSTEM POINTERS & KEY CODES
; =============================================================================
OSRDCH          = &FFE0         ; Read character from current input stream
OSWRCH          = &FFEE         ; Write character to VDU / output stream
OSWORD          = &FFF1         ; General OSWORD call (A=7 for SOUND)
OSBYTE          = &FFF4         ; General OSBYTE call (*FX)

BASIC_PAGE_HI   = &18           ; High byte of BBC BASIC PAGE (&0E -> &0E00)
ZP_CONTROL_MODE = &80           ; 0 = Keyboard, 1 = Joystick (read by BASIC line 60)

; BBC internal negative INKEY values passed in X to OSBYTE &81 (Y=&FF)
; MOD: remapped from original Left Arrow (&E6) / Right Arrow (&86) / TAB (&9F)
KEY_FIRE_RETURN = &B6           ; INKEY(-74) = RETURN (original: &9F TAB)
KEY_LEFT_Z      = &9E           ; INKEY(-98) = Z      (original: &E6 Left Arrow)
KEY_RIGHT_X     = &BD           ; INKEY(-67) = X      (original: &86 Right Arrow)

; =============================================================================
; MODULE 1: PLAYER SHIP, LASER SHOTS, INPUT & COLLISION (&0900-&0DFF)
; Originally loaded from $.FBIRD1 (&0900-&0CFF) + $.FBIRD2 page 0 (&0D00-&0DFF)
; =============================================================================
UpdatePlayerAndLasers:
    JSR UpdatePlayerShip
    JMP UpdatePlayerFire
ClearLaserPool:
    LDX #&1D
    LDA #&00
L090A:
    DEX
    STA PlayerLaserPool,X
    BNE L090A
    RTS
UpdatePlayerFire:
    LDA #&00
    STA &37
    LDA &35
    BNE L091A
    RTS
L091A:
    LDA &3E
    BEQ L092D
    LDA #&80
    LDX #&00
    JSR OSBYTE
    TXA
    AND #&03
    BNE L093B
    JMP L0934
L092D:
    LDX #KEY_FIRE_RETURN
    JSR ScanKeyPressed
    BEQ L093B
L0934:
    LDA #&00
    STA &33
    JMP L095F
L093B:
    LDA &33
    BNE L0943
    LDA #&10
    STA &33
L0943:
    LDX &33
    DEX
    STX &33
    LDA #&01
    STA &34
    TXA
    CMP #&0F
    BEQ L0963
    CMP #&0A
    BEQ L0963
    CMP #&05
    BEQ L0963
    BCS L095F
    LDA #&01
    STA &33
L095F:
    LDA #&00
    STA &34
L0963:
    JSR SpawnLaserShot
    JSR SpawnLaserShot
    JSR SpawnLaserShot
SpawnLaserShot:
    LDA PtrLaserPool
    STA &70
    LDA PtrLaserPool+1
    STA &71
    LDA #&03
    STA &79
L097A:
    LDY #&00
    LDA (&70),Y
    BNE L09B0
    LDA &34
    BEQ L09ED
    LDA #&00
    STA &34
    LDA #&01
    STA (&70),Y
    LDA &88
    CLC
    ADC #&06
    TAX
    AND #&01
    BNE L0998
    DEX
    DEX
L0998:
    TXA
    LDY #&01
    STA (&70),Y
    LDA #&79
    INY
    STA (&70),Y
    LDA #&00
    LDY #&05
    STA (&70),Y
    LDY #&08
    LDA #&01
    STA (&70),Y
    STA &37
L09B0:
    LDY #&05
    LDA (&70),Y
    BEQ L09C4
    LDA #&00
    TAY
    STA (&70),Y
    LDA #&02
    LDY #&08
    STA (&70),Y
    JMP PlotPlayerLaserSprite
L09C4:
    LDY #&02
    LDA (&70),Y
    TAX
    DEX
    TXA
    STA (&70),Y
    LDA (&70),Y
    CMP #&04
    BNE L09D9
    LDA #&01
    LDY #&05
    STA (&70),Y
L09D9:
    LDA #&00
    STA &8B
    JSR PlotPlayerLaserSprite
    LDA &8B
    BEQ L09ED
    LDA #&01
    LDY #&05
    STA (&70),Y
    JSR CheckLaserCollisions
L09ED:
    JSR AdvanceLaserPtr
    DEC &79
    BNE L097A
    RTS
AdvanceLaserPtr:
    LDA &70
    CLC
    ADC #&0A
    STA &70
    LDA &71
    ADC #&00
    STA &71
    RTS
PlotPlayerLaserSprite:
    JMP PlotPlayerOrLaser
CheckLaserCollisions:
    LDY #&01
    LDA (&70),Y
    TAX
    INX
    STX &76
    STA &74
    INY
    LDA (&70),Y
    STA &75
    LDA &70
    PHA
    LDA &71
    PHA
    LDA &79
    PHA
    JSR TestBoxHit
    PLA
    STA &79
    PLA
    STA &71
    PLA
    STA &70
    RTS
TestBoxHit:
    LDA PtrAstroPoolRef
    STA &70
    LDA PtrAstroPoolRef+1
    STA &71
    LDA #&08
    STA &79
L0A39:
    LDY #&00
    LDA (&70),Y
    BEQ L0A87
    LDY #&08
    LDA (&70),Y
    BNE L0A87
    LDY #&01
    LDA (&70),Y
    SEC
    SBC &76
    CLC
    ADC #&07
    BCC L0A87
    INY
    LDA (&70),Y
    SEC
    SBC &75
    CLC
    ADC #&06
    BCC L0A87
    LDY #&05
    LDA #&10
    STA (&70),Y
    LDY #&08
    STA (&70),Y
    LDA #&04
    LDY #&09
    STA (&70),Y
    LDY #&01
    LDA (&70),Y
    TAX
    AND #&01
    BEQ L0A77
    INX
    INX
L0A77:
    TXA
    STA (&70),Y
    INY
    LDA (&70),Y
    TAX
    INX
    TXA
    STA (&70),Y
    LDA #&01
    STA &38
    RTS
L0A87:
    JSR AdvanceLaserPtr
    DEC &79
    BNE L0A39
    LDA #&08
    STA &79
    LDA PtrMegonPoolRef
    STA &70
    LDA PtrMegonPoolRef+1
    STA &71
L0A9C:
    LDY #&00
    LDA (&70),Y
    BEQ L0ADC
    LDY #&09
    LDA (&70),Y
    BNE L0ADC
    LDY #&01
    LDA (&70),Y
    SEC
    SBC &76
    CLC
    ADC #&04
    BCC L0ADC
    INY
    LDA (&70),Y
    SEC
    SBC &75
    CLC
    ADC #&06
    BCC L0ADC
    LDY #&09
    LDA #&02
    STA (&70),Y
    LDY #&05
    LDA #&04
    STA (&70),Y
    LDY #&06
    LDA (&70),Y
    BEQ L0AD4
    TAX
    DEX
    TXA
L0AD4:
    STA (&70),Y
    CLC
    ADC #&01
    STA &3F
    RTS
L0ADC:
    JSR AdvanceLaserPtr
    DEC &79
    BNE L0A9C
    LDA #&04
    STA &79
    LDA PtrFirebirdPoolRef
    STA &70
    LDA PtrFirebirdPoolRef+1
    STA &71
L0AF1:
    LDY #&00
    LDA (&70),Y
    BEQ L0B31
    LDY #&08
    LDA (&70),Y
    BNE L0B31
    LDY #&01
    LDA (&70),Y
    SEC
    SBC &76
    CLC
    ADC #&0C
    BCC L0B31
    INY
    LDA (&70),Y
    SEC
    SBC &75
    CLC
    ADC #&09
    BCC L0B31
    LDY #&09
    LDA #&02
    STA (&70),Y
    LDY #&05
    LDA #&04
    STA (&70),Y
    LDY #&06
    LDA (&70),Y
    BEQ L0B29
    TAX
    DEX
    TXA
L0B29:
    STA (&70),Y
    CLC
    ADC #&01
    STA &43
    RTS
L0B31:
    CLC
    LDA &70
    ADC #&14
    STA &70
    LDA &71
    ADC #&00
    STA &71
    DEC &79
    BNE L0AF1
    RTS
UpdatePlayerShip:
    LDA &36
    BNE L0B48
    RTS
L0B48:
    LDA #&00
    STA &8B
    LDA #&03
    STA PlayerAnimState
    LDA &4A
    BNE L0BA0
    STA PlayerAnimState
    LDA &3E
    BEQ L0B6B
    LDA #&80
    LDX #&01
    JSR OSBYTE
    TYA
    CMP #&64
    BCS L0B7C
    JMP L0B72
L0B6B:
    LDX #KEY_LEFT_Z
    JSR ScanKeyPressed
    BNE L0B7C
L0B72:
    LDA &88
    CMP #&00
    BEQ L0B7C
    TAX
    DEX
    STX &88
L0B7C:
    LDA &3E
    BEQ L0B8F
    LDA #&80
    LDX #&01
    JSR OSBYTE
    TYA
    CMP #&9C
    BCC L0BA0
    JMP L0B96
L0B8F:
    LDX #KEY_RIGHT_X
    JSR ScanKeyPressed
    BNE L0BA0
L0B96:
    LDA &88
    CMP #&96
    BEQ L0BA0
    TAX
    INX
    STX &88
L0BA0:
    LDA PtrPlayerObj
    STA &70
    LDA PtrPlayerObj+1
    STA &71
    LDY #&01
    LDA &88
    STA (&70),Y
    LDY #&02
    LDA #&7A
    STA (&70),Y
    JSR PlotPlayerOrLaser
    LDA &8B
    BEQ L0BBF
    LDA #&01
L0BBF:
    STA &39
    RTS
ScanKeyPressed:
    LDA #&81
    LDY #&FF
    JSR OSBYTE
    TXA
    CMP #&FF
    RTS
PlotPlayerOrLaser:
    LDY #&01
    LDA (&70),Y
    STA &73
    LDY #&08
    LDA (&70),Y
    ASL A
    STA &77
    ASL A
    CLC
    ADC &77
    TAX
    LDA PlayerSpriteDescTable,X
    STA &76
    INX
    LDA PlayerSpriteDescTable,X
    STA &75
    STA &77
    INX
    LDA &73
    AND #&01
    BNE L0BF5
    INX
    INX
L0BF5:
    LDA PlayerSpriteDescTable,X
    STA PlayerPlotLoad+1
    INX
    LDA PlayerSpriteDescTable,X
    STA PlayerPlotLoad+2
    LDY #&02
    LDA &73
    AND #&FE
    STA &73
    ASL &73
    ROL A
    ASL &73
    ROL A
    ASL &73
    ROL A
    AND #&07
    STA &74
    LDA (&70),Y
    AND #&FC
    STA &78
    LSR A
    LSR A
    ADC &74
    ADC &78
    ADC #&60
    STA &74
    LSR &74
    ROR &73
    LDA (&70),Y
    AND #&03
    ASL A
    STA &78
    TAY
    LDX #&00
    JMP PlayerPlotLoad
L0C38:
    TYA
    ADC #&07
    TAY
PlayerPlotLoad:
    LDA &0FFF,X ; Self-modified sprite data address
    BEQ L0C51
    PHA
    LSR A
    LSR A
    STA &7A
    LSR A
    LSR A
    ORA &7A
    AND (&73),Y
    ORA &8B
    STA &8B
    PLA
L0C51:
    STA (&73),Y
    INY
    STA (&73),Y
    INX
    DEC &77
    BNE L0C38
    DEC &76
    BEQ L0C80
    LDA &75
    STA &77
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC PlayerPlotLoad
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP PlayerPlotLoad
L0C80:
    RTS
PlayerPlotBuildResidue:
    EQUB &DD, &C6, &76, &F0, &21, &A5, &75, &85, &77, &A5, &78, &69, &02, &85, &78, &A8
    EQUB &69, &F8, &90, &CE, &85, &78, &A8, &A9, &7F, &65, &73, &85, &73, &A9, &02, &65
    EQUB &74, &85, &74, &4C, &63, &0C, &60, &FF
PtrPlayerObj:
    EQUW PlayerObject
PtrLaserPool:
    EQUW PlayerLaserPool
PtrAstroPoolRef:
    EQUW AstroObjectPool
PtrMegonPoolRef:
    EQUW MegonObjectPool
PtrFirebirdPoolRef:
    EQUW FirebirdObjectPool
    EQUB &00, &00
PlayerSpriteDescTable:
    EQUB &06, &06
    EQUW SprPlayerOdd
    EQUW SprPlayerEven
    EQUB &04, &01
    EQUW SprLaserOdd
    EQUW SprLaserEven
    EQUB &04, &01
    EQUW SprPlayerBlank
    EQUW SprPlayerBlank
    EQUB &06, &06
    EQUW SprPlayerBlank
    EQUW SprPlayerBlank
    EQUB &00, &00
SprPlayerOdd:
    EQUB &00, &00, &00, &20, &00, &00, &00, &00, &10, &30, &00, &00, &00, &00, &10, &30
    EQUB &00, &00, &00, &30, &30, &30, &30, &20, &00, &30, &30, &10, &30, &20, &00, &30
    EQUB &00, &00, &10, &20
SprPlayerEven:
    EQUB &00, &00, &10, &00, &00, &00, &00, &00, &30, &20, &00, &00, &00, &00, &30, &20
    EQUB &00, &00, &10, &30, &30, &30, &30, &00, &10, &30, &20, &30, &30, &00, &10, &20
    EQUB &00, &00, &30, &00
SprLaserOdd:
    EQUB &20, &20, &20, &00
SprLaserEven:
    EQUB &10, &10, &10, &00
SprPlayerBlank:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &FF, &00, &00, &00, &00, &00, &00, &00
PlayerObject:
    EQUB &00, &1A, &7A, &00, &00, &00, &00, &00
PlayerAnimState:
    EQUB &00, &00
PlayerLaserPool:
    EQUB &00, &29, &04, &00, &00, &01, &00, &00, &02, &00, &01, &29, &16, &00, &00, &00
    EQUB &00, &00, &01, &00, &01, &23, &6A, &00, &00, &00, &00, &00, &01, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00

; =============================================================================
; MODULE 2: EMBEDDED BBC BASIC II GAME CONTROLLER (&0E00-&1579)
; Executed automatically via PAGE=&0E00 / OLD / RUN from BootStart.
; Handles ENVELOPE 1/2/4 setup, level/sound DATA tables, MODE 2 game loop,
; death palette flash, lives countdown, and MODE 7 Top 10 high score table.
; =============================================================================
EmbeddedBasicProgram:
    ;  10 REM *****************************************************
    EQUB &0D, &00, &0A, &3B, &F4, &20, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    ;  20 REM *  COPYRIGHT 1983    KANSAS CITY SYSTEMS  * 
    EQUB &0D, &00, &14, &32, &F4, &20, &2A, &20, &20, &43, &4F, &50, &59, &52, &49, &47
    EQUB &48, &54, &20, &31, &39, &38, &33, &20, &20, &20, &20, &4B, &41, &4E, &53, &41
    EQUB &53, &20, &43, &49, &54, &59, &20, &53, &59, &53, &54, &45, &4D, &53, &20, &20
    EQUB &2A, &20
    ;  30 REM *****************************************************
    EQUB &0D, &00, &1E, &3B, &F4, &20, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    EQUB &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A, &2A
    ;  40 REM
    EQUB &0D, &00, &28, &05, &F4
    ;  50 DIMN$(10),A$(10)
    EQUB &0D, &00, &32, &12, &DE, &4E, &24, &28, &31, &30, &29, &2C, &41, &24, &28, &31
    EQUB &30, &29
    ;  60 ?&2355=?&80
    EQUB &0D, &00, &3C, &0F, &3F, &26, &32, &33, &35, &35, &3D, &3F, &26, &38, &30
    ;  70 PROCINIT
    EQUB &0D, &00, &46, &09, &F2, &49, &4E, &49, &54
    ;  80 FORI=0TO4000:NEXT:MODE2:PROCGAME1
    EQUB &0D, &00, &50, &19, &E3, &49, &3D, &30, &B8, &34, &30, &30, &30, &3A, &ED, &3A
    EQUB &EB, &32, &3A, &F2, &47, &41, &4D, &45, &31
    ;  90 MODE2:PROCGAME2
    EQUB &0D, &00, &5A, &0D, &EB, &32, &3A, &F2, &47, &41, &4D, &45, &32
    ; 100 IFLI>-1THEN90ELSEPROCSCORE
    EQUB &0D, &00, &64, &16, &E7, &4C, &49, &3E, &2D, &31, &8C, &8D, &44, &5A, &40, &8B
    EQUB &F2, &53, &43, &4F, &52, &45
    ; 110 MODE7:PROCHEAD
    EQUB &0D, &00, &6E, &0C, &EB, &37, &3A, &F2, &48, &45, &41, &44
    ; 120 FORI=0TO5000:NEXT:GOTO80
    EQUB &0D, &00, &78, &15, &E3, &49, &3D, &30, &B8, &35, &30, &30, &30, &3A, &ED, &3A
    EQUB &E5, &8D, &44, &50, &40
    ; 130 DEFPROCINIT
    EQUB &0D, &00, &82, &0A, &DD, &F2, &49, &4E, &49, &54
    ; 140 ST=&2412:FB=&2444:SC=&2323
    EQUB &0D, &00, &8C, &1E, &53, &54, &3D, &26, &32, &34, &31, &32, &3A, &46, &42, &3D
    EQUB &26, &32, &34, &34, &34, &3A, &53, &43, &3D, &26, &32, &33, &32, &33
    ; 150 ENVELOPE1,1,10,5,-20,7,1,4,20,0,18,-1,90,20:ENVELOPE2,1,47,-30,-100,20,20,20,127,127,0,-4,127,127:ENVELOPE4,1,-12,1,1,4,3,2,0,0,0,1,127,0
    EQUB &0D, &00, &96, &78, &E2, &31, &2C, &31, &2C, &31, &30, &2C, &35, &2C, &2D, &32
    EQUB &30, &2C, &37, &2C, &31, &2C, &34, &2C, &32, &30, &2C, &30, &2C, &31, &38, &2C
    EQUB &2D, &31, &2C, &39, &30, &2C, &32, &30, &3A, &E2, &32, &2C, &31, &2C, &34, &37
    EQUB &2C, &2D, &33, &30, &2C, &2D, &31, &30, &30, &2C, &32, &30, &2C, &32, &30, &2C
    EQUB &32, &30, &2C, &31, &32, &37, &2C, &31, &32, &37, &2C, &30, &2C, &2D, &34, &2C
    EQUB &31, &32, &37, &2C, &31, &32, &37, &3A, &E2, &34, &2C, &31, &2C, &2D, &31, &32
    EQUB &2C, &31, &2C, &31, &2C, &34, &2C, &33, &2C, &32, &2C, &30, &2C, &30, &2C, &30
    EQUB &2C, &31, &2C, &31, &32, &37, &2C, &30
    ; 160 DATA15,0,30,4,1,30,10,4
    EQUB &0D, &00, &A0, &18, &DC, &31, &35, &2C, &30, &2C, &33, &30, &2C, &34, &2C, &31
    EQUB &2C, &33, &30, &2C, &31, &30, &2C, &34
    ; 161 DATA20,1,35,5,2,40,15,4
    EQUB &0D, &00, &A1, &18, &DC, &32, &30, &2C, &31, &2C, &33, &35, &2C, &35, &2C, &32
    EQUB &2C, &34, &30, &2C, &31, &35, &2C, &34
    ; 162 DATA25,2,40,6,2,50,20,5
    EQUB &0D, &00, &A2, &18, &DC, &32, &35, &2C, &32, &2C, &34, &30, &2C, &36, &2C, &32
    EQUB &2C, &35, &30, &2C, &32, &30, &2C, &35
    ; 163 DATA30,3,45,7,2,60,25,5
    EQUB &0D, &00, &A3, &18, &DC, &33, &30, &2C, &33, &2C, &34, &35, &2C, &37, &2C, &32
    EQUB &2C, &36, &30, &2C, &32, &35, &2C, &35
    ; 164 DATA35,4,50,8,3,70,30,6
    EQUB &0D, &00, &A4, &18, &DC, &33, &35, &2C, &34, &2C, &35, &30, &2C, &38, &2C, &33
    EQUB &2C, &37, &30, &2C, &33, &30, &2C, &36
    ; 165 DATA40,5,55,9,3,80,35,6
    EQUB &0D, &00, &A5, &18, &DC, &34, &30, &2C, &35, &2C, &35, &35, &2C, &39, &2C, &33
    EQUB &2C, &38, &30, &2C, &33, &35, &2C, &36
    ; 166 DATA45,6,60,10,4,90,40,7
    EQUB &0D, &00, &A6, &19, &DC, &34, &35, &2C, &36, &2C, &36, &30, &2C, &31, &30, &2C
    EQUB &34, &2C, &39, &30, &2C, &34, &30, &2C, &37
    ; 167 DATA50,7,65,10,4,100,45,8
    EQUB &0D, &00, &A7, &1A, &DC, &35, &30, &2C, &37, &2C, &36, &35, &2C, &31, &30, &2C
    EQUB &34, &2C, &31, &30, &30, &2C, &34, &35, &2C, &38
    ; 180 DATA&11,2,140,5
    EQUB &0D, &00, &B4, &10, &DC, &26, &31, &31, &2C, &32, &2C, &31, &34, &30, &2C, &35
    ; 190 DATA&11,-15,80,1
    EQUB &0D, &00, &BE, &11, &DC, &26, &31, &31, &2C, &2D, &31, &35, &2C, &38, &30, &2C
    EQUB &31
    ; 200 DATA&11,-15,100,1
    EQUB &0D, &00, &C8, &12, &DC, &26, &31, &31, &2C, &2D, &31, &35, &2C, &31, &30, &30
    EQUB &2C, &31
    ; 210 DATA&12,4,130,50
    EQUB &0D, &00, &D2, &11, &DC, &26, &31, &32, &2C, &34, &2C, &31, &33, &30, &2C, &35
    EQUB &30
    ; 220 DATA&13,1,100,1
    EQUB &0D, &00, &DC, &10, &DC, &26, &31, &33, &2C, &31, &2C, &31, &30, &30, &2C, &31
    ; 225 ?&2395=7
    EQUB &0D, &00, &E1, &0C, &3F, &26, &32, &33, &39, &35, &3D, &37
    ; 230 FORI=0TO63:READQ:FB?I=Q:NEXT:FORI=0TO38STEP2:READQ:ST!I=Q:NEXT
    EQUB &0D, &00, &E6, &2D, &E3, &49, &3D, &30, &B8, &36, &33, &3A, &F3, &51, &3A, &46
    EQUB &42, &3F, &49, &3D, &51, &3A, &ED, &3A, &E3, &49, &3D, &30, &B8, &33, &38, &88
    EQUB &32, &3A, &F3, &51, &3A, &53, &54, &21, &49, &3D, &51, &3A, &ED
    ; 240 FORI=0TO10:N$(I)="........ ":A$(I)="     0":NEXTI
    EQUB &0D, &00, &F0, &2F, &E3, &49, &3D, &30, &B8, &31, &30, &3A, &4E, &24, &28, &49
    EQUB &29, &3D, &22, &2E, &2E, &2E, &2E, &2E, &2E, &2E, &2E, &20, &22, &3A, &41, &24
    EQUB &28, &49, &29, &3D, &22, &20, &20, &20, &20, &20, &30, &22, &3A, &ED, &49
    ; 250 ENDPROC
    EQUB &0D, &00, &FA, &05, &E1
    ; 260 DEFPROCGAME1
    EQUB &0D, &01, &04, &0B, &DD, &F2, &47, &41, &4D, &45, &31
    ; 270 CALL&2340
    EQUB &0D, &01, &0E, &0A, &D6, &26, &32, &33, &34, &30
    ; 280 PROCGAME3
    EQUB &0D, &01, &18, &0A, &F2, &47, &41, &4D, &45, &33
    ; 290 ENDPROC
    EQUB &0D, &01, &22, &05, &E1
    ; 300 DEFPROCGAME2
    EQUB &0D, &01, &2C, &0B, &DD, &F2, &47, &41, &4D, &45, &32
    ; 310 CALL&2356
    EQUB &0D, &01, &36, &0A, &D6, &26, &32, &33, &35, &36
    ; 320 PROCGAME3
    EQUB &0D, &01, &40, &0A, &F2, &47, &41, &4D, &45, &33
    ; 330 ENDPROC
    EQUB &0D, &01, &4A, &05, &E1
    ; 340 DEFPROCGAME3
    EQUB &0D, &01, &54, &0B, &DD, &F2, &47, &41, &4D, &45, &33
    ; 350 SOUND0,-15,4,30:SOUND&0,-15,6,30
    EQUB &0D, &01, &5E, &1C, &D4, &30, &2C, &2D, &31, &35, &2C, &34, &2C, &33, &30, &3A
    EQUB &D4, &26, &30, &2C, &2D, &31, &35, &2C, &36, &2C, &33, &30
    ; 360 FORN=0TO15:FORI=0TO15:VDU19,I,RND(2)-1,0,0,0:FORK=1TO5:NEXTK:NEXTI:NEXTN:VDU19,0,0,0,0,0:FORI=1TO15:VDU19,I,1,0,0,0:NEXT:CLG:FORI=0TO4000:NEXT
    EQUB &0D, &01, &68, &6A, &E3, &4E, &3D, &30, &B8, &31, &35, &3A, &E3, &49, &3D, &30
    EQUB &B8, &31, &35, &3A, &EF, &31, &39, &2C, &49, &2C, &B3, &28, &32, &29, &2D, &31
    EQUB &2C, &30, &2C, &30, &2C, &30, &3A, &E3, &4B, &3D, &31, &B8, &35, &3A, &ED, &4B
    EQUB &3A, &ED, &49, &3A, &ED, &4E, &3A, &EF, &31, &39, &2C, &30, &2C, &30, &2C, &30
    EQUB &2C, &30, &2C, &30, &3A, &E3, &49, &3D, &31, &B8, &31, &35, &3A, &EF, &31, &39
    EQUB &2C, &49, &2C, &31, &2C, &30, &2C, &30, &2C, &30, &3A, &ED, &3A, &DA, &3A, &E3
    EQUB &49, &3D, &30, &B8, &34, &30, &30, &30, &3A, &ED
    ; 370 LI=(?SC AND 15)+10*((?SC AND 240)):LI=LI-1:?SC=LI MOD10 + 16*((LI/10) MOD10)
    EQUB &0D, &01, &72, &48, &4C, &49, &3D, &28, &3F, &53, &43, &20, &80, &20, &31, &35
    EQUB &29, &2B, &31, &30, &2A, &28, &28, &3F, &53, &43, &20, &80, &20, &32, &34, &30
    EQUB &29, &29, &3A, &4C, &49, &3D, &4C, &49, &2D, &31, &3A, &3F, &53, &43, &3D, &4C
    EQUB &49, &20, &83, &31, &30, &20, &2B, &20, &31, &36, &2A, &28, &28, &4C, &49, &2F
    EQUB &31, &30, &29, &20, &83, &31, &30, &29
    ; 380 ENDPROC
    EQUB &0D, &01, &7C, &05, &E1
    ; 390 DEFPROCHEAD
    EQUB &0D, &01, &86, &0A, &DD, &F2, &48, &45, &41, &44
    ; 400 VDU23;8202;0;0;0:PRINT:PRINTTAB(20,2);"KANSAS CITY SYSTEMS":PRINTTAB(20,1);"(C) MIKE CHALK 1983"
    EQUB &0D, &01, &90, &50, &EF, &32, &33, &3B, &38, &32, &30, &32, &3B, &30, &3B, &30
    EQUB &3B, &30, &3A, &F1, &3A, &F1, &8A, &32, &30, &2C, &32, &29, &3B, &22, &4B, &41
    EQUB &4E, &53, &41, &53, &20, &43, &49, &54, &59, &20, &53, &59, &53, &54, &45, &4D
    EQUB &53, &22, &3A, &F1, &8A, &32, &30, &2C, &31, &29, &3B, &22, &28, &43, &29, &20
    EQUB &4D, &49, &4B, &45, &20, &43, &48, &41, &4C, &4B, &20, &31, &39, &38, &33, &22
    ; 410 PRINTTAB(0,5);CHR$(141);CHR$(157);CHR$(129);"GALACTIC FIREBIRD  ";CHR$(156):PRINTTAB(0,6);CHR$(141);CHR$(157);CHR$(129);"GALACTIC FIREBIRD  ";CHR$(156):PRINTTAB(0,10);CHR$(145);STRING$(19,"/"):PRINTTAB(0,21);CHR$(145);STRING$(19,"|")
    EQUB &0D, &01, &9A, &A5, &F1, &8A, &30, &2C, &35, &29, &3B, &BD, &28, &31, &34, &31
    EQUB &29, &3B, &BD, &28, &31, &35, &37, &29, &3B, &BD, &28, &31, &32, &39, &29, &3B
    EQUB &22, &47, &41, &4C, &41, &43, &54, &49, &43, &20, &46, &49, &52, &45, &42, &49
    EQUB &52, &44, &20, &20, &22, &3B, &BD, &28, &31, &35, &36, &29, &3A, &F1, &8A, &30
    EQUB &2C, &36, &29, &3B, &BD, &28, &31, &34, &31, &29, &3B, &BD, &28, &31, &35, &37
    EQUB &29, &3B, &BD, &28, &31, &32, &39, &29, &3B, &22, &47, &41, &4C, &41, &43, &54
    EQUB &49, &43, &20, &46, &49, &52, &45, &42, &49, &52, &44, &20, &20, &22, &3B, &BD
    EQUB &28, &31, &35, &36, &29, &3A, &F1, &8A, &30, &2C, &31, &30, &29, &3B, &BD, &28
    EQUB &31, &34, &35, &29, &3B, &C4, &31, &39, &2C, &22, &2F, &22, &29, &3A, &F1, &8A
    EQUB &30, &2C, &32, &31, &29, &3B, &BD, &28, &31, &34, &35, &29, &3B, &C4, &31, &39
    EQUB &2C, &22, &7C, &22, &29
    ; 420 FORX=1TO12:PRINTTAB(1,9+X);CHR$(145);"j":PRINTTAB(20,9+X);"5":NEXTX:PRINTTAB(5,9);"TOP 10 SCORES":PRINTTAB(3,22);"LAST SCORE";B$:PRINTTAB(13,24);CHR$(134);"PRESS ANY KEY TO CONTINUE";
    EQUB &0D, &01, &A4, &8C, &E3, &58, &3D, &31, &B8, &31, &32, &3A, &F1, &8A, &31, &2C
    EQUB &39, &2B, &58, &29, &3B, &BD, &28, &31, &34, &35, &29, &3B, &22, &6A, &22, &3A
    EQUB &F1, &8A, &32, &30, &2C, &39, &2B, &58, &29, &3B, &22, &35, &22, &3A, &ED, &58
    EQUB &3A, &F1, &8A, &35, &2C, &39, &29, &3B, &22, &54, &4F, &50, &20, &31, &30, &20
    EQUB &53, &43, &4F, &52, &45, &53, &22, &3A, &F1, &8A, &33, &2C, &32, &32, &29, &3B
    EQUB &22, &4C, &41, &53, &54, &20, &53, &43, &4F, &52, &45, &22, &3B, &42, &24, &3A
    EQUB &F1, &8A, &31, &33, &2C, &32, &34, &29, &3B, &BD, &28, &31, &33, &34, &29, &3B
    EQUB &22, &50, &52, &45, &53, &53, &20, &41, &4E, &59, &20, &4B, &45, &59, &20, &54
    EQUB &4F, &20, &43, &4F, &4E, &54, &49, &4E, &55, &45, &22, &3B
    ; 430 FORI=0TO9:PRINTTAB(3,11+I);CHR$(135);N$(I);A$(I);CHR$(145):NEXTI
    EQUB &0D, &01, &AE, &31, &E3, &49, &3D, &30, &B8, &39, &3A, &F1, &8A, &33, &2C, &31
    EQUB &31, &2B, &49, &29, &3B, &BD, &28, &31, &33, &35, &29, &3B, &4E, &24, &28, &49
    EQUB &29, &3B, &41, &24, &28, &49, &29, &3B, &BD, &28, &31, &34, &35, &29, &3A, &ED
    EQUB &49
    ; 440 *FX4,1
    EQUB &0D, &01, &B8, &0A, &2A, &46, &58, &34, &2C, &31
    ; 450 *FX15,0
    EQUB &0D, &01, &C2, &0B, &2A, &46, &58, &31, &35, &2C, &30
    ; 460 A$=GET$
    EQUB &0D, &01, &CC, &08, &41, &24, &3D, &BE
    ; 470 CLS
    EQUB &0D, &01, &D6, &05, &DB
    ; 480 ENDPROC
    EQUB &0D, &01, &E0, &05, &E1
    ; 490 DEFPROCSCORE
    EQUB &0D, &01, &EA, &0B, &DD, &F2, &53, &43, &4F, &52, &45
    ; 500 B$="":FORI=1TO6:B$=B$+CHR$(?(&2316+I)):NEXTI:IFVAL(B$)=0THEN570
    EQUB &0D, &01, &F4, &35, &42, &24, &3D, &22, &22, &3A, &E3, &49, &3D, &31, &B8, &36
    EQUB &3A, &42, &24, &3D, &42, &24, &2B, &BD, &28, &3F, &28, &26, &32, &33, &31, &36
    EQUB &2B, &49, &29, &29, &3A, &ED, &49, &3A, &E7, &BB, &28, &42, &24, &29, &3D, &30
    EQUB &8C, &8D, &54, &7A, &42
    ; 510 I=0
    EQUB &0D, &01, &FE, &07, &49, &3D, &30
    ; 520 IFI>9THEN570ELSEIFVAL(A$(I))<=VAL(B$)THEN530ELSEI=I+1:GOTO520
    EQUB &0D, &02, &08, &2F, &E7, &49, &3E, &39, &8C, &8D, &54, &7A, &42, &8B, &E7, &BB
    EQUB &28, &41, &24, &28, &49, &29, &29, &3C, &3D, &BB, &28, &42, &24, &29, &8C, &8D
    EQUB &54, &52, &42, &8B, &49, &3D, &49, &2B, &31, &3A, &E5, &8D, &54, &48, &42
    ; 530 FORJ=10TOI+1STEP-1:N$(J)=N$(J-1):A$(J)=A$(J-1):NEXTJ:A$(I)=B$
    EQUB &0D, &02, &12, &38, &E3, &4A, &3D, &31, &30, &B8, &49, &2B, &31, &88, &2D, &31
    EQUB &3A, &4E, &24, &28, &4A, &29, &3D, &4E, &24, &28, &4A, &2D, &31, &29, &3A, &41
    EQUB &24, &28, &4A, &29, &3D, &41, &24, &28, &4A, &2D, &31, &29, &3A, &ED, &4A, &3A
    EQUB &41, &24, &28, &49, &29, &3D, &42, &24
    ; 540 *FX4,0
    EQUB &0D, &02, &1C, &0A, &2A, &46, &58, &34, &2C, &30
    ; 550 *FX15,0
    EQUB &0D, &02, &26, &0B, &2A, &46, &58, &31, &35, &2C, &30
    ; 560 CLS:PRINTTAB(2,10);"ENTER YOUR NAME":PRINTTAB(5,14);:INPUTA$:A$=LEFT$(A$,8):N$(I)=A$+STRING$(9-LEN(A$)," "):CLS
    EQUB &0D, &02, &30, &4F, &DB, &3A, &F1, &8A, &32, &2C, &31, &30, &29, &3B, &22, &45
    EQUB &4E, &54, &45, &52, &20, &59, &4F, &55, &52, &20, &4E, &41, &4D, &45, &22, &3A
    EQUB &F1, &8A, &35, &2C, &31, &34, &29, &3B, &3A, &E8, &41, &24, &3A, &41, &24, &3D
    EQUB &C0, &41, &24, &2C, &38, &29, &3A, &4E, &24, &28, &49, &29, &3D, &41, &24, &2B
    EQUB &C4, &39, &2D, &A9, &28, &41, &24, &29, &2C, &22, &20, &22, &29, &3A, &DB
    ; 570 ENDPROC
    EQUB &0D, &02, &3A, &05, &E1
    ; End of BBC BASIC program (&1578-&1579)
    EQUB &0D, &FF

; =============================================================================
; SEGMENT 2: MAIN 6502 GAME ENGINE (&1900-&2FFF)
; (&157A-&18FF intentionally left unemitted for BBC BASIC variable/array heap)
; =============================================================================
ORG &1900

; =============================================================================
; MODULE 3: ASTRO BLASTERS AI, ENERGY BOLTS & SPRITES (&1900-&207F)
; =============================================================================
UpdateAstroBlasters:
    JSR SpawnAstroBlasters
    JSR UpdateAstroBolts
    JSR EraseDeadAstros
    JMP RenderAllAstros
ResetAstroBlasters:
    JSR ResetAstroPoolPtr
    LDA #&00
    LDY #&50
L1913:
    DEY
    STA (&70),Y
    BNE L1913
    LDA #&0A
    LDY #&05
    STA &78
L191E:
    LDA &78
    STA (&70),Y
    ADC #&14
    STA &78
    JSR AdvanceAstroPoolPtr
    DEC &79
    BNE L191E
    JSR ClearAstroBoltSlot
    LDA #&00
    LDY #&78
L1934:
    DEY
    STA (&70),Y
    BNE L1934
    RTS
L193A:
    JMP L19B4
UpdateAstroBolts:
    LDA &30
    BEQ L193A
    JSR AstroPrngStep
    LDA &8C
    CMP &7D
    BCS L193A
    LDA &8E
    AND #&0E
    STA &78
    ASL A
    ASL A
    ADC &78
    TAY
    JSR ResetAstroPoolPtr
    LDA (&70),Y
    BEQ L193A
    INY
    LDA (&70),Y
    STA &72
    INY
    LDA (&70),Y
    STA &73
    INY
    INY
    INY
    INY
    INY
    LDA (&70),Y
    BNE L193A
    LDA #&04
    STA (&70),Y
    INY
    LDA (&70),Y
    BNE L19B4
    INY
    LDA (&70),Y
    BNE L19B4
    JSR ClearAstroBoltSlot
    LDA &7C
    STA &79
    LDY #&00
L1986:
    LDA (&70),Y
    BEQ L1994
    JSR AdvanceAstroPoolPtr
    DEC &79
    BNE L1986
    JMP L19B4
L1994:
    LDA #&01
    STA (&70),Y
    INY
    LDA &72
    AND #&01
    BNE L19A1
    INC &72
L19A1:
    LDA &72
    ADC #&04
    STA (&70),Y
    INY
    LDA &73
    ADC #&04
    STA (&70),Y
    LDY #&08
    LDA #&02
    STA (&70),Y
L19B4:
    JSR ClearAstroBoltSlot
L19B7:
    LDY #&00
    LDA (&70),Y
    BEQ L19C0
    JSR CheckAstroBoltHit
L19C0:
    JSR AdvanceAstroPoolPtr
    DEC &79
    BNE L19B7
    RTS
CheckAstroBoltHit:
    LDY #&02
    LDA (&70),Y
    CMP #&7F
    BNE L19D6
    LDY #&00
    TYA
    STA (&70),Y
    RTS
L19D6:
    TAX
    INX
    TXA
    STA (&70),Y
    RTS
ClearAstroBoltSlot:
    LDA PtrAstroBoltPool
    STA &70
    LDA PtrAstroBoltPool+1
    STA &71
    LDA #&0C
    STA &79
    RTS
EraseDeadAstros:
    JSR ClearAstroBoltSlot
L19EE:
    LDY #&00
    LDA (&70),Y
    BEQ L19F7
    JSR PlotAstroSprite
L19F7:
    LDY #&08
    LDA (&70),Y
    CMP #&03
    BNE L1A05
    LDA #&00
    LDY #&00
    STA (&70),Y
L1A05:
    JSR AdvanceAstroPoolPtr
    DEC &79
    BNE L19EE
    RTS
AstroPrngStep:
    LDA &84
    ADC &8C
    AND #&07
    ADC #&01
    ADC &85
    STA &85
    LDA #&00
    ADC &86
    AND #&07
    ADC #&80
    STA &86
    LDA #&04
    STA &72
    LDY #&00
    LDX #&29
L1A2B:
    TXA
    LDX &8C,Y
    ADC.ABS &008C,Y
    ADC (&85),Y
    STA.ABS &008C,Y
    INY
    DEC &72
    BNE L1A2B
    RTS
SpawnAstroBlasters:
    LDA #&00
    STA &8A
    JSR AstroPrngStep
    JSR CalcAstroSpawnQuota
    LDA &31
    BEQ L1A76
    LDA &7E
    STA &73
    LDA &8C
    CMP &7F
    BCS L1ACA
    LDA &8D
    CMP #&14
    BCS L1ACA
    JSR ResetAstroPoolPtr
L1A5D:
    LDY #&00
    LDA (&70),Y
    BEQ L1A6F
    LDY #&08
    LDA (&70),Y
    BNE L1A6F
    LDY #&09
    LDA (&70),Y
    BEQ L1A79
L1A6F:
    JSR AdvanceAstroPoolPtr
    DEC &79
    BNE L1A5D
L1A76:
    JMP L1ACA
L1A79:
    LDY #&04
    LDA #&7F
    STA (&70),Y
    JSR AstroMoveStep
    JMP L1ACA
AstroMoveStep:
    JSR AstroPrngStep
    LDA &8C
    AND #&07
    ADC #&08
    LDY #&05
    STA (&70),Y
    LDY #&09
    LDA &8D
    AND #&07
    CMP &73
    BMI L1ABA
    LDA #&01
    STA (&70),Y
    LDA &8E
L1AA2:
    CMP #&9B
    BCS L1AAB
L1AA6:
    LDY #&03
    STA (&70),Y
    RTS
L1AAB:
    AND #&7F
    STA &72
    LDA &8F
    AND #&0F
    ADC &72
    ADC #&0D
    JMP L1AA6
L1ABA:
    LDA #&02
    STA (&70),Y
    LDA &8E
    AND #&0F
    ADC &88
    SEC
    SBC #&03
    JMP L1AA2
L1ACA:
    LDX #&8E
L1ACC:
    LDA AstroStateA,X
    STA AstroTargetY,X
    DEX
    BNE L1ACC
    LDA &80
    BEQ L1AEA
    DEC &81
    DEC &81
    LDA &81
    CMP #&FE
    BNE L1AF8
    LDA #&9E
    INC &89
    JMP L1AF8
L1AEA:
    INC &81
    INC &81
    LDA &81
    CMP #&A0
    BNE L1AF8
    LDA #&00
    INC &89
L1AF8:
    STA &81
    TAX
    LDA &82
    CLC
    ADC AstroOrbitTable,X
    STA AstroTargetX
    LDA &83
    CLC
    ADC AstroOrbitTable+1,X
    STA AstroTargetY
    JSR ResetAstroPoolPtr
    LDA #&00
    STA &78
L1B14:
    LDY #&00
    LDA (&70),Y
    BNE L1B2E
    LDY #&05
    LDA (&70),Y
    BEQ L1B28
    SEC
    SBC #&01
    STA (&70),Y
    JMP L1B31
L1B28:
    JSR ActivateAstroSlot
    JMP L1B31
L1B2E:
    JSR UpdateActiveAstro
L1B31:
    DEC &79
    BEQ L1B42
    JSR AdvanceAstroPoolPtr
    LDA &78
    CLC
    ADC #&14
    STA &78
    JMP L1B14
L1B42:
    JSR AstroPrngStep
    LDA &8C
    CMP &89
    BCS L1B65
    LDA &8D
    CMP #&7E
    BCS L1B65
    STA &82
    LDA &8E
    AND #&3F
    ADC #&08
    STA &83
    LDA &8F
    AND #&01
    STA &80
    LDA #&02
    STA &89
L1B65:
    RTS
UpdateActiveAstro:
    INC &8A
    LDY #&07
    LDA (&70),Y
    BEQ L1B73
    TAX
    DEX
    TXA
    STA (&70),Y
L1B73:
    LDY #&09
    LDA (&70),Y
    BEQ L1BB0
    CMP #&03
    BNE L1B80
    JMP L1C8D
L1B80:
    CMP #&04
    BNE L1B87
    JMP L1CAD
L1B87:
    LDY #&02
    LDA (&70),Y
    CMP #&7F
    BNE L1B9C
    LDY #&00
    LDA #&00
    STA (&70),Y
    LDA #&14
    LDY #&05
    STA (&70),Y
    RTS
L1B9C:
    LDY #&05
    LDA (&70),Y
    BEQ L1BAA
    SEC
    SBC #&01
    STA (&70),Y
    JMP L1BBF
L1BAA:
    JSR AstroMoveStep
    JMP L1BBF
L1BB0:
    LDX &78
    LDA AstroTargetX,X
    LDY #&03
    STA (&70),Y
    INY
    LDA AstroTargetY,X
    STA (&70),Y
L1BBF:
    LDY #&01
    LDA (&70),Y
    STA &74
    INY
    LDA (&70),Y
    STA &75
    LDY #&03
    LDA (&70),Y
    LDY #&01
    CMP (&70),Y
    BEQ L1BDD
    BCC L1BDB
    INC &74
    JMP L1BDD
L1BDB:
    DEC &74
L1BDD:
    LDA &74
    STA (&70),Y
    ADC &8C
    STA &8C
    LDY #&04
    LDA (&70),Y
    LDY #&02
    CMP (&70),Y
    BEQ L1BF8
    BCC L1BF6
    INC &75
    JMP L1BF8
L1BF6:
    DEC &75
L1BF8:
    LDA &75
    STA (&70),Y
    ADC &84
    STA &84
    RTS
ResetAstroPoolPtr:
    LDA PtrAstroPool
    STA &70
    LDA PtrAstroPool+1
    STA &71
    LDA #&08
    STA &79
    RTS
AdvanceAstroPoolPtr:
    LDA &70
    CLC
    ADC #&0A
    STA &70
    LDA &71
    ADC #&00
    STA &71
    RTS
CalcAstroSpawnQuota:
    LDA #&20
    SEC
    SBC &87
    CMP #&20
    BEQ L1C50
    AND #&1E
    ASL A
    ASL A
    CLC
    ADC AstroScreenBase
    STA &70
    LDA AstroScreenBase+1
    ADC #&00
    STA &71
    LDX &87
    LDY #&02
L1C3C:
    LDA #&54
    STA (&70),Y
    INY
    STA (&70),Y
    INY
    STA (&70),Y
    INY
    STA (&70),Y
    TYA
    ADC #&05
    TAY
    DEX
    BNE L1C3C
L1C50:
    RTS
ActivateAstroSlot:
    LDA &32
    BEQ L1C8C
    LDA &87
    BEQ L1C8C
    TAX
    DEX
    TXA
    STA &87
    BNE L1C64
    LDA #&C8
    STA &7F
L1C64:
    LDY #&00
    LDA #&01
    STA (&70),Y
    TXA
    LSR A
    LDA #&50
    BCS L1C76
    SEC
    SBC &87
    JMP L1C78
L1C76:
    ADC &87
L1C78:
    LDY #&01
    STA (&70),Y
    INY
    LDA #&05
    STA (&70),Y
    LDY #&08
    LDA #&01
    STA (&70),Y
    INY
    LDA #&03
    STA (&70),Y
L1C8C:
    RTS
L1C8D:
    LDY #&01
    LDA (&70),Y
    LDY #&03
    CMP (&70),Y
    BNE L1CAA
    LDY #&02
    LDA (&70),Y
    LDY #&04
    CMP (&70),Y
    BNE L1CAA
    LDY #&08
    LDA #&00
    STA (&70),Y
    INY
    STA (&70),Y
L1CAA:
    JMP L1BB0
L1CAD:
    LDY #&05
    LDA (&70),Y
    BEQ L1CC2
    TAX
    DEX
    TXA
    STA (&70),Y
    LDA #&03
    CLC
    ADC (&70),Y
    LDY #&08
    STA (&70),Y
    RTS
L1CC2:
    LDY #&00
    STA (&70),Y
    LDY #&08
    STA (&70),Y
    INY
    STA (&70),Y
    RTS
RenderAllAstros:
    JSR ResetAstroPoolPtr
L1CD1:
    LDY #&00
    LDA (&70),Y
    BEQ L1CDA
    JSR PlotAstroSprite
L1CDA:
    DEC &79
    BEQ L1CE4
    JSR AdvanceAstroPoolPtr
    JMP L1CD1
L1CE4:
    RTS
PlotAstroSprite:
    LDY #&01
    LDA (&70),Y
    STA &73
    LDY #&08
    LDA (&70),Y
    CMP #&04
    BCC L1D15
    JSR AstroPrngStep
    LDA &8C
    AND #&3F
    LDA PtrAstroOrbitTable
    ADC &8C
    STA AstroPlotLoad+1
    LDA PtrAstroOrbitTable+1
    STA AstroPlotLoad+2
    LDA #&05
    STA &76
    LDA #&03
    STA &75
    STA &77
    JMP L1D40
L1D15:
    ASL A
    STA &77
    ASL A
    CLC
    ADC &77
    TAX
    LDA AstroSpriteDescTable,X
    STA &76
    INX
    LDA AstroSpriteDescTable,X
    STA &75
    STA &77
    INX
    LDA &73
    AND #&01
    BNE L1D33
    INX
    INX
L1D33:
    LDA AstroSpriteDescTable,X
    STA AstroPlotLoad+1
    INX
    LDA AstroSpriteDescTable,X
    STA AstroPlotLoad+2
L1D40:
    LDY #&02
    LDA &73
    AND #&FE
    STA &73
    ASL &73
    ROL A
    ASL &73
    ROL A
    ASL &73
    ROL A
    AND #&07
    STA &74
    LDA (&70),Y
    AND #&FC
    STA &78
    LSR A
    LSR A
    ADC &74
    ADC &78
    ADC #&60
    STA &74
    LSR &74
    ROR &73
    LDA (&70),Y
    AND #&03
    ASL A
    STA &78
    TAY
    LDX #&00
    JMP AstroPlotLoad
L1D76:
    TYA
    ADC #&07
    TAY
AstroPlotLoad:
    LDA &0FFF,X ; Self-modified sprite data address
    STA (&73),Y
    INY
    STA (&73),Y
    INX
    DEC &77
    BNE L1D76
    DEC &76
    BEQ L1DAC
    LDA &75
    STA &77
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC AstroPlotLoad
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP AstroPlotLoad
L1DAC:
    RTS
    EQUB &29, &01, &D0
AstroOrbitTable:
    EQUB &0F, &00, &10, &00, &11, &00, &12, &00, &13, &01, &14, &01, &15, &02, &16, &02
    EQUB &17, &03, &18, &04, &19, &05, &1A, &06, &1B, &07, &1C, &08, &1C, &09, &1C, &0A
    EQUB &1D, &0B, &1D, &0C, &1D, &0D, &1D, &0E, &1D, &0F, &1D, &10, &1D, &11, &1D, &12
    EQUB &1C, &13, &1C, &14, &1C, &15, &1B, &16, &1A, &17, &19, &18, &18, &19, &17, &1A
    EQUB &16, &1B, &15, &1B, &15, &1B, &14, &1C, &13, &1C, &12, &1D, &11, &1D, &10, &1D
    EQUB &0F, &1D, &0E, &1D, &0D, &1D, &0C, &1D, &0B, &1D, &0A, &1C, &09, &1C, &08, &1B
    EQUB &07, &1B, &06, &1A, &05, &19, &04, &18, &03, &17, &02, &16, &01, &15, &01, &14
    EQUB &01, &13, &00, &12, &00, &11, &00, &10, &00, &0F, &00, &0E, &00, &0D, &00, &0C
    EQUB &00, &0B, &01, &0A, &01, &09, &01, &08, &02, &07, &03, &06, &04, &05, &05, &04
    EQUB &06, &03, &07, &02, &08, &02, &09, &01, &0A, &01, &0B, &00, &0C, &00, &0D, &00
PtrAstroPool:
    EQUW AstroObjectPool
AstroScreenBase:
    EQUB &48, &33, &00, &00
PtrAstroOrbitTable:
    EQUW AstroOrbitTable
PtrAstroBoltPool:
    EQUW AstroBoltPool
    EQUB &00, &00, &1D, &11
AstroSpriteDescTable:
    EQUB &07, &04
    EQUW SprAstroOdd
    EQUW SprAstroEven
    EQUB &04, &02
    EQUW SprAstroBoltOdd
    EQUW SprAstroBoltEven
    EQUB &04, &01
    EQUW SprAstroBeamOdd
    EQUW SprAstroBeamEven
    EQUB &05, &03
    EQUW SprAstroBlank
    EQUW SprAstroBlank
    EQUB &00, &00, &13, &1C, &12, &1D
SprAstroBlank:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &07, &1B, &06, &1A
SprAstroOdd:
    EQUB &00, &00, &00, &00, &00, &03, &01, &02, &00, &06, &0C, &02, &00, &04, &04, &00
    EQUB &00, &06, &0C, &02, &00, &03, &01, &02
SprAstroEven:
    EQUB &00, &00, &00, &00, &01, &02, &03, &00, &01, &0C, &09, &00, &00, &08, &08, &00
    EQUB &01, &0C, &09, &00, &01, &02, &03, &00, &00
SprAstroBoltOdd:
    EQUB &00, &00, &00, &02, &00, &08
SprAstroBoltEven:
    EQUB &00, &00, &01, &00, &04, &00, &00, &00, &00
SprAstroBeamOdd:
    EQUB &00, &0A, &0A, &00
SprAstroBeamEven:
    EQUB &00, &05, &05, &00, &00, &00, &00, &00, &14, &1F, &2C, &1F
AstroObjectPool:
    EQUB &04, &02, &45, &1F, &4B, &1F, &04, &01, &54, &1F, &58, &1F, &05, &03, &FC, &1E
    EQUB &FC, &1E, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &FF, &FF, &FF, &FF
    EQUB &00, &00, &00, &00, &00, &03, &01, &02, &00, &06, &0C, &02, &00, &04, &04, &00
    EQUB &00, &06, &0C, &02, &00, &03, &01, &02, &00, &00, &00, &00, &01, &02, &03, &00
AstroBoltPool:
    EQUB &01, &0C, &09, &00, &00, &08, &08, &00, &01, &0C, &09, &00, &01, &02, &03, &00
    EQUB &00, &00, &00, &00, &02, &00, &08, &00, &00, &01, &00, &04, &00, &00, &00, &00
    EQUB &00, &0A, &0A, &00, &00, &05, &05, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF
AstroStateA:
    EQUB &FF
AstroTargetX:
    EQUB &FF
AstroTargetY:
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00
; =============================================================================
; MODULE 4: PALETTE, HUD, SCORE/LIVES, MAIN LOOP, LEVELS & SOUND (&2080-&24FF)
; =============================================================================
InitPaletteAndCursor:
    LDX #&09
L2082:
    LDA #&13
    JSR OSWRCH
    LDA Mode2PaletteTable,Y
    INY
    JSR OSWRCH
    LDA Mode2PaletteTable,Y
    INY
    JSR OSWRCH
    LDA #&00
    JSR OSWRCH
    LDA #&00
    JSR OSWRCH
    LDA #&00
    JSR OSWRCH
    DEX
    BNE L2082
    LDA #&17
    JSR OSWRCH
    LDA #&00
    JSR OSWRCH
    LDA #&0A
    JSR OSWRCH
    LDA #&20
    JSR OSWRCH
    LDX #&06
L20BD:
    LDA #&00
    JSR OSWRCH
    DEX
    BNE L20BD
    LDA #&0A
    LDX #&0A
    LDY #&0A
    JSR OSBYTE
    RTS
ResetScoreAndLives:
    LDA #&00
    STA ScoreBcdHi
    STA ScoreBcdMid
    STA ScoreBcdLo
    LDA #&02
    STA LivesBcd
    RTS
UnusedPrintBytes:
    LDY #&00
    TAX
L20E3:
    LDA (&70),Y
    JSR OSWRCH
    INY
    DEX
    BNE L20E3
    RTS
ClearFrameEventFlags:
    LDA #&00
    STA &38
    STA &3F
    STA &43
    STA &8B
    RTS
UpdateScoreAndHud:
    LDA #&00
    STA &4C
    LDA &38
    BEQ L2104
    LDA #&04
    STA &4C
L2104:
    LDA &38
    BEQ L2113
    LDA #&01
    STA &4C
    LDA #&50
    LDX #&00
    JSR AddScoreBcd
L2113:
    LDA &3F
    BEQ L2128
    LDA #&02
    STA &4C
    LDA &3F
    CMP #&01
    BNE L2128
    LDA #&25
    LDX #&01
    JSR AddScoreBcd
L2128:
    LDA &43
    BEQ L213D
    LDA #&03
    STA &4C
    LDA &43
    CMP #&01
    BNE L213D
    LDA #&50
    LDX #&02
    JSR AddScoreBcd
L213D:
    LDA HudRefreshCounter
    TAX
    INX
    TXA
    AND #&03
    STA HudRefreshCounter
    BEQ L214D
    JMP ClearFrameEventFlags
L214D:
    LDY #&04
    LDX #&08
L2151:
    LDA ScoreBcdMinus1,Y
    AND #&0F
    CLC
    ADC #&30
    STA ScoreAsciiPrefix,X
    DEX
    LDA ScoreBcdMinus1,Y
    LSR A
    LSR A
    LSR A
    LSR A
    CLC
    ADC #&30
    STA ScoreAsciiPrefix,X
    DEX
    DEY
    BNE L2151
    LDA #&05
    STA &78
L2172:
    LDA ScoreAsciiDigits,X
    CMP #&30
    BNE L2183
    LDA #&20
    STA ScoreAsciiDigits,X
    INX
    DEC &78
    BNE L2172
L2183:
    LDA LivesAsciiDigits
    CMP #&30
    BNE L218F
    LDA #&20
    STA LivesAsciiDigits
L218F:
    LDX #&00
    LDY #&01
    JSR VduMoveCursorXY
    LDA PtrScoreString
    STA &70
    LDA PtrScoreString+1
    STA &71
    LDA #&06
    JSR PrintLenBytes
    LDX #&0F
    LDY #&01
    JSR VduMoveCursorXY
    LDA PtrLivesString
    STA &70
    LDA PtrLivesString+1
    STA &71
    LDA #&02
    JSR PrintLenBytes
    JMP ClearFrameEventFlags
VduMoveCursorXY:
    LDA #&1F
    JSR OSWRCH
    TXA
    JSR OSWRCH
    TYA
    JMP OSWRCH
PrintLenBytes:
    STA &78
    LDY #&00
L21CF:
    LDA (&70),Y
    JSR OSWRCH
    INY
    DEC &78
    BNE L21CF
    RTS
AddScoreBcd:
    SED
    CLC
    ADC ScoreBcdLo
    STA ScoreBcdLo
    TXA
    ADC ScoreBcdMid
    STA ScoreBcdMid
    BCC L21F8
    LDA #&04
    STA &4C
    LDA LivesBcd
    ADC #&00
    STA LivesBcd
    SEC
L21F8:
    LDA ScoreBcdHi
    ADC #&00
    STA ScoreBcdHi
    CLD
    RTS
HudRefreshCounter:
    EQUB &EA
InitNewGame:
    JSR ResetScoreAndLives
InitNewLife:
    LDA #&01
    STA &4B
    STA &36
    STA &35
    JSR InitPaletteAndCursor
    JSR ClearFrameEventFlags
    JSR ResetMegonPool
    JSR ResetAstroBlasters
    JSR ClearLaserPool
    JSR ResetFirebirdPool
    LDA #&4B
    STA &88
    LDA #&00
    STA &87
    STA &80
    STA &81
    STA &4A
    STA &4A
    LDA #&01
    STA &31
    STA &47
    STA &30
    LDA #&14
    STA &45
    STA &47
    LDA #&50
    STA &82
    LDA #&3C
    STA &83
    LDA #&02
    STA &49
    RTS
RunGameFrame:
    JSR UpdateMegonBombs
    JSR UpdateAstroBlasters
    JSR UpdateFirebirds
    JSR UpdatePlayerAndLasers
    JSR UpdateScoreAndHud
    JMP FrameDelayLoop
UpdateWaveSpawnTimer:
    LDA WaveSpawnCountdown
    BNE L2263
L2262:
    RTS
L2263:
    TAX
    DEX
    TXA
    STA WaveSpawnCountdown
    BNE L2277
    JSR ResetAstroBlasters
    LDA #&01
    STA &32
    STA &3A
    STA &44
    RTS
L2277:
    CMP #&2A
    BCS L2262
    LDA &87
    CMP &4F
    BEQ L2262
    TAX
    INX
    STX &87
    RTS
WaveSpawnCountdown:
    EQUB &EA
FrameDelayLoop:
    LDX #&00
    LDA FirebirdObjectPool
    BNE L228F
    INX
L228F:
    LDA FirebirdSlot1
    BNE L2295
    INX
L2295:
    LDA FirebirdSlot2
    BNE L229B
    INX
L229B:
    LDA FirebirdSlot3
    BNE L22A1
    INX
L22A1:
    TXA
    ASL A
    ASL A
    STA FrameDelayWork
    LDA #&08
    SEC
    SBC &8A
    ASL A
    ASL A
    CLC
    ADC FrameDelayWork
    TAX
    LDA &4B
    BEQ L22B9
    LDA #&0E
L22B9:
    CLC
    ADC FrameDelayWork
    STA FrameDelayWork
    STA FrameDelayWork
    LDA &36
    BEQ L22C9
    LDA #&0B
L22C9:
    CLC
    ADC FrameDelayWork
    TAX
    BNE L22D1
    RTS
L22D1:
    LDY #&43
L22D3:
    DEY
    BNE L22D3
    DEX
    BNE L22D1
    RTS
FrameDelayWork:
    EQUB &EA, &EA, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
PtrScoreString:
    EQUW ScoreAsciiDigits
PtrLivesString:
    EQUW LivesAsciiDigits
    EQUB &00, &00, &7D, &FF, &FF, &FF, &FF, &FF
ScoreAsciiPrefix:
    EQUB &FF
ScoreAsciiDigits:
    EQUS "  6350"                ; Score ASCII display buffer (6 chars)
LivesAsciiDigits:
    EQUS " 0"                    ; Lives ASCII display buffer (2 chars)
ScoreBcdMinus1:
    EQUB &7F
ScoreBcdHi:
    EQUB &00
ScoreBcdMid:
    EQUB &00
ScoreBcdLo:
    EQUB &00
LivesBcd:
    EQUB &03, &FF, &FF, &FF, &FF, &FF
Mode2PaletteTable:
    EQUB &04, &07, &01, &05, &02, &03, &07, &02, &08, &01, &09, &06, &0A, &0C, &0B, &03
    EQUB &0F, &03, &FF, &FF, &FF, &FF, &FF
GameStartEntry:
    LDA ControlModeFlag
    STA &3E
    JSR InitNewGame
    LDA #&00
    STA CurrentLevelIndex
    LDA #&20
    STA &4F
    JMP L2363
SavedEnemyCount:
    EQUB &EA
ControlModeFlag:
    EQUB &00
NextLifeEntry:
    LDA ControlModeFlag
    STA &3E
    JSR InitNewLife
    LDA SavedEnemyCount
    STA &4F
L2363:
    JSR LoadLevelParameters
L2366:
    JSR UpdateWaveSpawnTimer
    LDA WaveSpawnCountdown
    BNE L237B
    LDA &87
    ORA &8A
    BNE L237B
    JSR AdvanceLevel
    LDA #&20
    STA &4F
L237B:
    JSR RunGameFrame
    JSR PlaySoundEffect
    LDA &39
    BEQ L2366
    LDA &87
    CLC
    ADC &8A
    STA SavedEnemyCount
    RTS
DeadMainLoopJump:
    JMP L2366
AdvanceLevel:
    LDA CurrentLevelIndex
    CMP #&01 ; Patched to #&07 (8 levels) by BASIC line 225 (?&2395=7)
    BCS LoadLevelParameters
    TAX
    INX
    STX CurrentLevelIndex
LoadLevelParameters:
    LDA #&00
    STA &32
    STA &3A
    STA &44
    LDA CurrentLevelIndex
    ASL A
    ASL A
    ASL A
    TAX
    LDA LevelParamTable,X
    STA &7F
    LDA LevelParamTable+1,X
    STA &7E
    LDA LevelParamTable+2,X
    STA &7D
    LDA LevelParamTable+3,X
    STA &7C
    LDA LevelParamTable+4,X
    STA &46
    LDA LevelParamTable+5,X
    STA &48
    LDA LevelParamTable+6,X
    STA &3B
    LDA LevelParamTable+7,X
    STA &3C
    LDA #&FF
    STA WaveSpawnCountdown
    RTS
CurrentLevelIndex:
    EQUB &EA
PlaySoundEffect:
    LDA &4C
    BNE L23E6
    LDA &37
    BNE L23E4
    RTS
L23E4:
    LDA #&05
L23E6:
    TAX
    DEX
    TXA
    ASL A
    ASL A
    ASL A
    STA SoundBlockOffset
    LDA PtrSoundTable
    CLC
    ADC SoundBlockOffset
    TAX
    LDA PtrSoundTable+1
    ADC #&00
    TAY
    LDA #&07
    JMP OSWORD
SoundBlockOffset:
    EQUB &EA, &FF, &FF, &FF, &FF, &FF
PtrSoundTable:
    EQUW SoundParamTable
    EQUB &00, &00, &FF, &FF, &FF, &FF, &FF, &FF
SoundParamTable:
    EQUB &11, &00, &02, &00, &8C, &00, &05, &00, &11, &00, &F1, &FF, &50, &00, &01, &00
    EQUB &11, &00, &F1, &FF, &64, &00, &01, &00, &12, &00, &F1, &FF, &64, &00, &0A, &00
    EQUB &13, &00, &01, &00, &64, &00, &01, &00, &00, &00, &FF, &FF, &FF, &FF, &00, &00
    EQUB &00, &00
LevelParamTable:
    EQUB &05, &04, &1E, &04, &01, &1E, &0A, &04, &0F, &02, &1E, &08, &02, &32, &1E, &06
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
; =============================================================================
; MODULE 5: FIREBIRDS AI, FLIGHT PATHS, BOMBS & SPRITES (&2500-&2BFF)
; =============================================================================
UpdateFirebirds:
    JSR SpawnFirebirdWave
    JSR EraseDeadFirebirds
    JSR MoveAllFirebirds
    JSR UpdateFirebirdBombs
    JMP RenderAllFirebirds
ResetFirebirdPool:
    JSR ResetFirebirdPoolPtr
    LDA #&00
    LDY #&50
L2516:
    DEY
    STA (&70),Y
    BNE L2516
    RTS
FirebirdPrngStep:
    LDA &84
    ADC &8C
    AND #&07
    ADC #&01
    ADC &85
    STA &85
    LDA #&00
    ADC &86
    AND #&07
    ADC #&80
    STA &86
    LDA #&04
    STA &72
    LDY #&00
    LDX #&29
L253A:
    TXA
    LDX &8C,Y
    ADC.ABS &008C,Y
    ADC (&85),Y
    STA.ABS &008C,Y
    INY
    DEC &72
    BNE L253A
    RTS
SpawnFirebirdWave:
    LDA &44
    BNE L2550
L254F:
    RTS
L2550:
    JSR FirebirdPrngStep
    LDA &8C
    CMP &45
    BCS L254F
    JSR ResetFirebirdPoolPtr
    LDA &46
    STA &79
    LDY #&00
L2562:
    LDA (&70),Y
    BEQ L258B
    JSR AdvanceFirebirdPoolPtr
    DEC &79
    BNE L2562
    RTS
ResetFirebirdPoolPtr:
    LDA PtrFirebirdPool
    STA &70
    LDA PtrFirebirdPool+1
    STA &71
    LDA #&04
    STA &79
    RTS
AdvanceFirebirdPoolPtr:
    LDA &70
    CLC
    ADC #&14
    STA &70
    LDA &71
    ADC #&00
    STA &71
    RTS
L258B:
    JSR InitFirebirdDive
    BCS L254F
    JSR StepFirebirdPath
    LDY #&00
    LDA #&01
    STA (&70),Y
    LDA FirebirdTempX
    INY
    STA (&70),Y
    LDA FirebirdTempY
    INY
    STA (&70),Y
    LDY #&09
    LDA #&00
    STA (&70),Y
    LDY #&05
    LDA #&50
    STA (&70),Y
    LDY #&06
    LDA #&03
    STA (&70),Y
    RTS
InitFirebirdDive:
    JSR FirebirdPrngStep
    LDA &8C
    CMP #&74
    BCS L25D8
    STA FirebirdTempX
    LDA &8D
    CMP #&50
    BCS L25D8
    ADC #&04
    STA FirebirdTempY
    LDA &8E
    AND #&3F
    ADC #&3F
    STA FirebirdTempZ
L25D8:
    RTS
FirebirdTempX:
    EQUB &EA
FirebirdTempY:
    EQUB &EA
FirebirdTempZ:
    EQUB &EA
StepFirebirdPath:
    LDY #&03
    LDA FirebirdTempX
    STA (&70),Y
    LDA FirebirdTempY
    INY
    STA (&70),Y
    LDA FirebirdTempZ
    LDY #&07
    STA (&70),Y
    RTS
MoveAllFirebirds:
    JSR ResetFirebirdPoolPtr
L25F4:
    LDY #&00
    LDA (&70),Y
    BEQ L25FD
    JSR UpdateSingleFirebird
L25FD:
    JSR AdvanceFirebirdPoolPtr
    DEC &79
    BNE L25F4
    RTS
UpdateSingleFirebird:
    LDA #&00
    STA FirebirdPlotMode
    LDY #&09
    LDA (&70),Y
    BEQ L261F
    CMP #&03
    BEQ L2619
    CMP #&02
    BEQ L261C
    RTS
L2619:
    JMP L269B
L261C:
    JMP L26A9
L261F:
    LDY #&08
    LDA #&00
    STA (&70),Y
    LDY #&05
    LDA (&70),Y
    BEQ CheckFirebirdAttack
    TAX
    DEX
    TXA
    STA (&70),Y
CheckFirebirdAttack:
    LDY #&07
    LDA (&70),Y
    BNE L2641
    JSR InitFirebirdDive
    BCS L2646
    JSR StepFirebirdPath
    JMP L2646
L2641:
    TAX
    DEX
    TXA
    STA (&70),Y
L2646:
    LDY #&0A
    LDA (&70),Y
    TAX
    INX
    TXA
    CMP #&48
    BCC L2653
    LDA #&00
L2653:
    STA (&70),Y
    ASL A
    TAX
    LDA FirebirdFlightPath,X
    CLC
    LDY #&03
    ADC (&70),Y
    LDY #&01
    CMP (&70),Y
    BEQ L2677
    BCS L2671
    LDA (&70),Y
    SEC
    SBC #&01
    STA (&70),Y
    JMP L2677
L2671:
    LDA (&70),Y
    ADC #&00
    STA (&70),Y
L2677:
    INX
    LDA FirebirdFlightPath,X
    CLC
    LDY #&04
    ADC (&70),Y
    LDY #&02
    CMP (&70),Y
    BEQ L2698
    BCS L2692
    LDA (&70),Y
    SEC
    SBC #&01
    STA (&70),Y
    JMP L2698
L2692:
    LDA (&70),Y
    ADC #&00
    STA (&70),Y
L2698:
    JMP PlotFirebirdSprite
L269B:
    LDA #&01
    STA FirebirdPlotMode
    LDA #&00
    LDY #&08
    STA (&70),Y
    JMP PlotFirebirdSprite
L26A9:
    LDA #&01
    STA FirebirdPlotMode
    LDY #&08
    LDA #&02
    STA (&70),Y
    LDY #&05
    LDA (&70),Y
    BEQ L26C2
    TAX
    DEX
    TXA
    STA (&70),Y
    JMP CheckFirebirdAttack
L26C2:
    LDY #&06
    LDA (&70),Y
    BEQ L26D2
    JSR CheckFirebirdAttack
    LDY #&09
    LDA #&00
    STA (&70),Y
    RTS
L26D2:
    LDY #&00
    LDA #&00
    STA (&70),Y
    LDY #&08
    LDA #&01
    STA (&70),Y
    JSR CheckFirebirdAttack
    LDY #&00
    LDA #&00
    STA (&70),Y
    RTS
FirebirdPlotMode:
    EQUB &EA
UpdateFirebirdBombs:
    LDA &47
    BNE L26EE
L26ED:
    RTS
L26EE:
    JSR FirebirdPrngStep
    LDA &8C
    CMP #&80
    BCS L26ED
    LDA &8D
    CMP &48
    BCS L26ED
    JSR ResetFirebirdPoolPtr
    LDA &8E
    AND #&03
    ASL A
    ASL A
    STA &78
    ASL A
    ASL A
    CLC
    ADC &78
    CLC
    ADC &70
    STA &70
    LDA &71
    ADC #&00
    STA &71
    LDY #&00
    LDA (&70),Y
    BEQ L26ED
    LDY #&0B
    LDA (&70),Y
    BNE L26ED
    LDY #&09
    LDA (&70),Y
    BNE L26ED
    LDY #&01
    LDA (&70),Y
    AND #&01
    BNE L26ED
    LDY #&05
    LDA (&70),Y
    BNE L26ED
    LDA &8F
    AND #&07
    CMP &49
    BCS L276F
    LDY #&01
    CLC
    LDA (&70),Y
    ADC #&04
    LDY #&0E
    STA (&70),Y
    LDY #&0F
    LDA #&00
    STA (&70),Y
    LDY #&0B
    LDA #&01
    STA (&70),Y
    LDY #&09
    LDA #&03
    STA (&70),Y
    LDY #&02
    LDA (&70),Y
    CLC
    ADC #&05
    LDY #&0C
    STA (&70),Y
    LDA #&04
    LDY #&0D
    STA (&70),Y
    RTS
L276F:
    LDY #&0B
    LDA #&02
    STA (&70),Y
    LDY #&01
    LDA (&70),Y
    CLC
    ADC #&04
    LDY #&0C
    STA (&70),Y
    LDY #&02
    LDA (&70),Y
    CLC
    ADC #&05
    LDY #&0D
    STA (&70),Y
    LDY #&13
    LDA #&03
    STA (&70),Y
    RTS
PlotFirebirdSprite:
    LDY #&01
    LDA (&70),Y
    STA &73
    LDY #&08
    LDA (&70),Y
    ASL A
    STA &77
    ASL A
    CLC
    ADC &77
    TAX
    LDA FirebirdSpriteDescTable,X
    STA &76
    INX
    LDA FirebirdSpriteDescTable,X
    STA &75
    STA &77
    INX
    LDA &73
    AND #&01
    BNE L27BA
    INX
    INX
L27BA:
    LDA FirebirdSpriteDescTable,X
    STA FirebirdPlotLoad0+1
    STA FirebirdPlotLoad1+1
    INX
    LDA FirebirdSpriteDescTable,X
    STA FirebirdPlotLoad0+2
    STA FirebirdPlotLoad1+2
    LDY #&02
    LDA &73
    AND #&FE
    STA &73
    ASL &73
    ROL A
    ASL &73
    ROL A
    ASL &73
    ROL A
    AND #&07
    STA &74
    LDA (&70),Y
    AND #&FC
    STA &78
    LSR A
    LSR A
    ADC &74
    ADC &78
    ADC #&60
    STA &74
    LSR &74
    ROR &73
    LDA (&70),Y
    AND #&03
    ASL A
    STA &78
    TAY
    LDX #&00
    LDA FirebirdPlotMode
    BNE FirebirdPlotLoad1
    JMP FirebirdPlotLoad0
L2808:
    TYA
    ADC #&07
    TAY
FirebirdPlotLoad0:
    LDA &0FFF,X ; Self-modified sprite data address
    STA (&73),Y
    INY
    LDA #&00
    STA (&73),Y
    INX
    DEC &77
    BNE L2808
    DEC &76
    BEQ L2840
    LDA &75
    STA &77
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC FirebirdPlotLoad0
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP FirebirdPlotLoad0
L2840:
    RTS
L2841:
    TYA
    ADC #&07
    TAY
FirebirdPlotLoad1:
    LDA &0FFF,X ; Self-modified sprite data address
    STA (&73),Y
    INY
    STA (&73),Y
    INX
    DEC &77
    BNE L2841
    DEC &76
    BEQ L2877
    LDA &75
    STA &77
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC FirebirdPlotLoad1
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP FirebirdPlotLoad1
L2877:
    RTS
RenderAllFirebirds:
    JSR ResetFirebirdPoolPtr
L287B:
    LDY #&0B
    LDA (&70),Y
    CMP #&01
    BNE L2886
    JSR UpdateFirebirdAnim
L2886:
    JSR AdvanceFirebirdPoolPtr
    DEC &79
    BNE L287B
    RTS
UpdateFirebirdAnim:
    LDY #&0D
    LDA (&70),Y
    STA &76
    LDA #&45
    STA &75
    LDY #&0C
    LDA (&70),Y
    CLC
    ADC #&04
    STA &77
    JSR CheckFirebirdBounds
    LDY #&0F
    LDA (&70),Y
    BEQ L28BB
    LDA #&06
    STA &76
    LDA #&00
    STA &75
    LDY #&0C
    LDA (&70),Y
    STA &77
    JSR CheckFirebirdBounds
L28BB:
    LDY #&0C
    LDA (&70),Y
    CLC
    LDY #&0D
    ADC (&70),Y
    CMP #&7F
    BCS L28D0
    LDA (&70),Y
    CLC
    ADC #&04
    STA (&70),Y
    RTS
L28D0:
    LDY #&0F
    LDA #&01
    STA (&70),Y
    LDY #&0D
    LDA (&70),Y
    SEC
    SBC #&02
    LDY #&0C
    LDA (&70),Y
    CLC
    ADC #&02
    STA (&70),Y
    CMP #&7C
    BCS L28FD
    LDY #&09
    LDA (&70),Y
    CMP #&03
    BNE L28FC
    LDA #&00
    STA (&70),Y
    LDY #&07
    LDA #&00
    STA (&70),Y
L28FC:
    RTS
L28FD:
    LDA #&00
    LDY #&0B
    STA (&70),Y
    LDY #&09
    STA (&70),Y
    RTS
CheckFirebirdBounds:
    LDY #&0E
    LDA (&70),Y
    AND #&FE
    STA &73
    ASL &73
    ROL A
    ASL &73
    ROL A
    ASL &73
    ROL A
    AND #&07
    STA &74
    LDA &77
    AND #&FC
    STA &78
    LSR A
    LSR A
    ADC &74
    ADC &78
    ADC #&60
    STA &74
    LSR &74
    ROR &73
    LDA &77
    AND #&03
    ASL A
    STA &78
    TAY
L2939:
    LDA &75
    STA (&73),Y
    INY
    LDA &75
    STA (&73),Y
    DEC &76
    BEQ L2963
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC L2939
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP L2939
L2963:
    RTS
EraseDeadFirebirds:
    JSR ResetFirebirdPoolPtr
    LDA &70
    CLC
    ADC #&0B
    STA &70
    LDA &71
    ADC #&00
    STA &71
L2974:
    LDY #&00
    LDA (&70),Y
    CMP #&02
    BNE L297F
    JSR EraseOneFirebird
L297F:
    JSR AdvanceFirebirdPoolPtr
    DEC &79
    BNE L2974
L2986:
    RTS
EraseOneFirebird:
    LDA #&01
    STA FirebirdPlotMode
    JSR PlotFirebirdSprite
    LDY #&02
    LDA (&70),Y
    TAX
    INX
    INX
    TXA
    STA (&70),Y
    CMP #&80
    BCC L2986
    LDY #&00
    LDA #&00
    STA (&70),Y
    RTS
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF, &FF, &FF
FirebirdFlightPath:
    EQUB &10, &06, &11, &05, &12, &04, &13, &03, &14, &02, &15, &01, &16, &00, &17, &00
    EQUB &18, &00, &19, &00, &1A, &00, &1B, &00, &1C, &00, &1D, &01, &1E, &02, &1F, &03
    EQUB &20, &04, &20, &05, &20, &06, &20, &07, &20, &08, &1F, &09, &1E, &0A, &1D, &0B
    EQUB &1C, &0C, &1B, &0C, &1A, &0C, &19, &0C, &18, &0C, &17, &0C, &16, &0C, &15, &0B
    EQUB &14, &0A, &13, &09, &12, &08, &11, &07, &10, &06, &0F, &05, &0E, &04, &0D, &03
    EQUB &0C, &02, &0B, &01, &0A, &00, &09, &00, &08, &00, &07, &00, &06, &00, &05, &00
    EQUB &04, &00, &03, &01, &02, &02, &01, &03, &00, &04, &00, &05, &00, &06, &00, &07
    EQUB &00, &08, &01, &09, &02, &0A, &03, &0B, &04, &0C, &05, &0C, &06, &0C, &07, &0C
    EQUB &08, &0C, &09, &0C, &0A, &0C, &0B, &0B, &0C, &0A, &0D, &09, &0E, &08, &0F, &07
    EQUB &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE, &BE
PtrFirebirdPool:
    EQUW FirebirdObjectPool
FirebirdScreenBase:
    EQUB &48, &63, &00, &00
PtrFirebirdPath:
    EQUW FirebirdFlightPath
PtrFirebirdBombPool:
    EQUW FirebirdBombPool
    EQUB &00, &00
FirebirdSpriteDescTable:
    EQUB &09, &06
    EQUW SprFirebirdA_Odd
    EQUW SprFirebirdA_Even
    EQUB &09, &06
    EQUW SprFirebirdBlank
    EQUW SprFirebirdBlank
    EQUB &09, &06
    EQUW SprFirebirdB_Odd
    EQUW SprFirebirdB_Even
    EQUB &05, &02, &00, &00
    EQUW SprFirebirdBomb
    EQUB &00, &00, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
SprFirebirdA_Even:
    EQUB &00, &00, &00, &00, &00, &00, &00, &41, &C3, &C3, &00, &00, &00, &C3, &C3, &C3
    EQUB &82, &00, &00, &C6, &C9, &CC, &82, &00, &00, &C6, &C9, &CC, &82, &00, &00, &C3
    EQUB &C3, &C3, &82, &00, &41, &C3, &41, &41, &C3, &00, &41, &82, &00, &00, &C3, &00
SprFirebirdA_Odd:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &C3, &C3, &82, &00, &00, &41, &C3, &C3
    EQUB &C3, &00, &00, &41, &CC, &C6, &C9, &00, &00, &41, &CC, &C6, &C9, &00, &00, &41
    EQUB &C3, &C3, &C3, &00, &00, &C3, &82, &82, &C3, &82, &00, &C3, &00, &00, &41, &82
    EQUB &00, &00, &00, &00
SprFirebirdB_Even:
    EQUB &00, &00, &00, &00, &00, &00, &00, &10, &30, &30, &00, &00, &00, &30, &30, &30
    EQUB &20, &00, &00, &30, &30, &30, &20, &00, &00, &30, &30, &30, &20, &00, &00, &30
    EQUB &30, &30, &20, &00, &10, &30, &10, &10, &30, &00, &10, &20, &00, &00, &30, &00
SprFirebirdB_Odd:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &30, &30, &20, &00, &00, &10, &30, &30
    EQUB &30, &00, &00, &10, &30, &30, &30, &00, &00, &10, &30, &30, &30, &00, &00, &10
    EQUB &30, &30, &30, &00, &00, &30, &20, &20, &30, &20, &00, &30, &00, &00, &10, &20
SprFirebirdBlank:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
SprFirebirdBomb:
    EQUB &00, &00, &00, &00, &AA, &AA, &FF, &AA, &55, &00, &00, &00
FirebirdObjectPool:
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &FF, &FF
FirebirdSlot1:
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &00, &00
FirebirdSlot2:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00
FirebirdSlot3:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00
FirebirdBombPool:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00
; =============================================================================
; MODULE 6: MEGON BOMBS & SPREADING EXPLOSIONS (&2C00-&2FFF)
; =============================================================================
MegonPrngStep:
    LDA &84
    ADC &8C
    AND #&07
    ADC #&01
    ADC &85
    STA &85
    LDA #&00
    ADC &86
    AND #&07
    ADC #&80
    STA &86
    LDA #&04
    STA &72
    LDY #&00
    LDX #&29
L2C1E:
    TXA
    LDX &8C,Y
    ADC.ABS &008C,Y
    ADC (&85),Y
    STA.ABS &008C,Y
    INY
    DEC &72
    BNE L2C1E
    RTS
ResetMegonPool:
    LDY #&50
    LDA #&00
L2C33:
    DEY
    STA MegonObjectPool,Y
    BNE L2C33
    RTS
UpdateMegonBombs:
    LDA &3A
    BEQ L2C46
    LDA &3D
    BEQ L2C49
    TAX
    DEX
    STX &3D
L2C46:
    JMP L2CBC
L2C49:
    JSR MegonPrngStep
    LDA &8C
    CMP &3B
    BCS L2C46
    LDA &8D
    CMP #&0A
    BCC L2C46
    CMP #&94
    BCS L2C46
    STA &78
    JSR ResetMegonPoolPtr
    LDA &3C
    STA &79
L2C65:
    LDY #&00
    LDA (&70),Y
    BEQ L2C75
    JSR AdvanceMegonPoolPtr
    DEC &79
    BNE L2C65
    JMP L2CBC
L2C75:
    LDA #&01
    STA (&70),Y
    LDY #&09
    LDA #&01
    STA (&70),Y
    LDY #&05
    LDA #&04
    STA (&70),Y
    LDY #&06
    LDA #&02
    STA (&70),Y
    LDY #&01
    LDA &78
    AND #&FE
    STA (&70),Y
    INY
    LDA #&04
    STA (&70),Y
    LDA #&06
    STA &3D
    JMP L2CBC
ResetMegonPoolPtr:
    LDA PtrMegonPool
    STA &70
    LDA PtrMegonPool+1
    STA &71
    LDA #&08
    STA &79
    RTS
AdvanceMegonPoolPtr:
    CLC
    LDA &70
    ADC #&0A
    STA &70
    LDA &71
    ADC #&00
    STA &71
    RTS
L2CBC:
    JSR ResetMegonPoolPtr
L2CBF:
    LDY #&00
    LDA (&70),Y
    BEQ L2CC8
    JSR UpdateSingleMegon
L2CC8:
    JSR AdvanceMegonPoolPtr
    DEC &79
    BNE L2CBF
    RTS
UpdateSingleMegon:
    LDY #&09
    LDA (&70),Y
    BEQ L2CE3
    CMP #&01
    BEQ L2D3E
    CMP #&02
    BEQ L2D56
    CMP #&03
    BEQ L2D07
    RTS
L2CE3:
    LDY #&08
    LDA #&00
    STA (&70),Y
L2CE9:
    JSR PlotMegonSprite
    LDY #&02
    LDA (&70),Y
    TAX
    INX
    TXA
    STA (&70),Y
    CMP #&7D
    BEQ L2CFA
    RTS
L2CFA:
    LDY #&09
    LDA #&03
    STA (&70),Y
    LDA #&07
    LDY #&05
    STA (&70),Y
    RTS
L2D07:
    LDY #&05
    LDA (&70),Y
    CLC
    ADC #&06
    LDY #&08
    STA (&70),Y
    JSR AdvanceMegonExplosion
    LDY #&05
    LDA (&70),Y
    TAX
    DEX
    TXA
    STA (&70),Y
    CMP #&FF
    BNE PlotMegonSprite
    LDY #&00
    LDA #&00
    STA (&70),Y
    JMP PlotMegonSprite
AdvanceMegonExplosion:
    LDY #&05
    LDA (&70),Y
    CMP #&03
    BCC L2D3D
    LDY #&01
    LDA (&70),Y
    TAX
    DEX
    DEX
    TXA
    STA (&70),Y
L2D3D:
    RTS
L2D3E:
    LDY #&05
    LDA (&70),Y
    LDY #&08
    STA (&70),Y
    LDY #&05
    TAX
    DEX
    TXA
    STA (&70),Y
    BNE PlotMegonSprite
    LDY #&09
    STA (&70),Y
    JMP PlotMegonSprite
L2D56:
    LDY #&08
    LDA #&05
    STA (&70),Y
    LDY #&05
    LDA (&70),Y
    TAX
    DEX
    TXA
    STA (&70),Y
    BNE L2CE9
    LDY #&06
    LDA (&70),Y
    BEQ L2D76
    LDY #&09
    LDA #&00
    STA (&70),Y
    JMP L2CE9
L2D76:
    LDY #&00
    STA (&70),Y
    LDA #&0E
    LDY #&08
    STA (&70),Y
    JMP L2CE9
PlotMegonSprite:
    LDY #&01
    LDA (&70),Y
    STA &73
    LDY #&08
    LDA (&70),Y
    ASL A
    STA &77
    ASL A
    CLC
    ADC &77
    TAX
    LDA MegonSpriteDescTable,X
    STA &76
    INX
    LDA MegonSpriteDescTable,X
    STA &75
    STA &77
    INX
    LDA &73
    AND #&01
    BNE L2DAB
    INX
    INX
L2DAB:
    LDA MegonSpriteDescTable,X
    STA MegonPlotLoad+1
    INX
    LDA MegonSpriteDescTable,X
    STA MegonPlotLoad+2
    LDY #&02
    ASL &73
    ROL A
    ASL &73
    ROL A
    ASL &73
    ROL A
    AND #&07
    STA &74
    LDA (&70),Y
    AND #&FC
    STA &78
    LSR A
    LSR A
    ADC &74
    ADC &78
    ADC #&60
    STA &74
    LSR &74
    ROR &73
    LDA (&70),Y
    AND #&03
    ASL A
    STA &78
    TAY
    LDX #&00
    JMP MegonPlotLoad
L2DE8:
    TYA
    ADC #&07
    TAY
MegonPlotLoad:
    LDA &0FFF,X ; Self-modified sprite data address
    STA (&73),Y
    INY
    STA (&73),Y
    INX
    DEC &77
    BNE L2DE8
    DEC &76
    BEQ L2E1E
    LDA &75
    STA &77
    LDA &78
    ADC #&02
    STA &78
    TAY
    ADC #&F8
    BCC MegonPlotLoad
    STA &78
    TAY
    LDA #&7F
    ADC &73
    STA &73
    LDA #&02
    ADC &74
    STA &74
    JMP MegonPlotLoad
L2E1E:
    RTS
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF
PtrMegonPool:
    EQUW MegonObjectPool
    EQUB &00, &00, &FF, &FF, &FF, &FF
MegonObjectPool:
    EQUB &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF, &FF
    EQUB &FF, &FF, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
MegonSpriteDescTable:
    EQUB &05, &02, &00, &00
    EQUW SprMegon0
    EQUB &04, &02, &00, &00
    EQUW SprMegon1
    EQUB &03, &02, &00, &00
    EQUW SprMegon2
    EQUB &02, &02, &00, &00
    EQUW SprMegon3
    EQUB &01, &02, &00, &00
    EQUW SprMegon4
    EQUB &05, &02, &00, &00
    EQUW SprMegon5
    EQUB &03, &0C, &00, &00
    EQUW SprMegonBlank
    EQUB &03, &0C, &00, &00
    EQUW SprMegonBlank2
    EQUB &03, &0C, &00, &00
    EQUW SprMegonBlank3
    EQUB &03, &0C, &00, &00
    EQUW SprMegonExp5
    EQUB &03, &0A, &00, &00
    EQUW SprMegonExp4
    EQUB &03, &08, &00, &00
    EQUW SprMegonExp3
    EQUB &03, &06, &00, &00
    EQUW SprMegonExp2
    EQUB &03, &04, &00, &00
    EQUW SprMegonExp1
    EQUB &05, &02, &00, &00
    EQUW SprMegonBlank
    EQUB &00, &00
SprMegon0:
    EQUB &00, &00, &3F, &3F, &2A, &15, &3F, &3F, &15, &2A
SprMegon1:
    EQUB &3F, &3F, &2A, &15, &3F, &3F, &15, &2A, &00, &00
SprMegon2:
    EQUB &2A, &15, &3F, &3F, &15, &2A, &00, &00, &00, &00
SprMegon3:
    EQUB &3F, &3F, &15, &2A, &00, &00, &00, &00, &FF, &FF
SprMegon4:
    EQUB &15, &2A, &00, &00, &FF, &FF, &FF, &FF, &FF, &FF
SprMegon5:
    EQUB &00, &00, &30, &30, &30, &30, &30, &30, &30, &30, &FF, &FF, &FF, &FF
SprMegonExp1:
    EQUB &00, &3F, &3F, &00, &15, &3F, &3F, &2A, &3F, &3F, &3F, &3F
SprMegonExp2:
    EQUB &00, &3F, &3F, &3F, &3F, &00, &15, &3F, &3F, &3F, &3F, &2A, &3F, &3F, &3F, &3F
    EQUB &3F, &3F, &00, &3F
SprMegonExp3:
    EQUB &00, &3F, &3F, &3F, &3F, &3F, &3F, &00, &15, &3F, &3F, &3F, &3F, &3F, &3F, &2A
    EQUB &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F
SprMegonExp4:
    EQUB &00, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &00, &15, &3F, &3F, &3F, &3F, &3F
    EQUB &3F, &3F, &3F, &2A, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F
SprMegonBlank:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
SprMegonBlank2:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
SprMegonBlank3:
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00
SprMegonExp5:
    EQUB &00, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &00, &15, &3F, &3F, &3F
    EQUB &3F, &3F, &3F, &3F, &3F, &3F, &3F, &2A, &3F, &3F, &3F, &3F, &3F, &3F, &3F, &3F
    EQUB &3F, &3F, &3F, &3F, &FF, &FF, &FF, &FF, &FF, &FF, &00, &00, &00, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &02, &00, &00, &00
    EQUB &00, &00, &02, &00, &00, &00, &00, &00, &00, &00, &02, &00, &02, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &00, &02, &00, &00, &00
    EQUB &00, &00, &00, &00, &00, &00, &00, &00, &00, &00

; =============================================================================
; SEGMENT 3: DISPOSABLE ONE-SHOT BOOTSTRAP (&3000)
; Placed at &3000 (MODE 2 screen RAM), so it is harmlessly overwritten once
; the embedded BBC BASIC controller executes MODE 2.
; =============================================================================
ORG &3000

BootStart:
    CLD
    LDX #&FF
    TXS                         ; Restore full 6502 stack after loader scatter
    LDA #&04                    ; OSBYTE &04, X=1: disable cursor editing keys
    LDX #&01
    JSR OSBYTE
    LDA #&0F                    ; OSBYTE &0F, X=1: flush input buffer
    LDX #&01
    JSR OSBYTE
BootWaitKey:
    JSR OSRDCH                  ; Wait for K (Keyboard) or J (Joystick)
    AND #&DF                    ; Uppercase fold
    CMP #&4B                    ; 'K' -> Keyboard
    BEQ BootSelectKeyboard
    CMP #&4A                    ; 'J' -> Joystick
    BEQ BootSelectJoystick
    CMP #&00                    ; SPACE (&20 & &DF = 0) -> Keyboard convenience
    BEQ BootSelectKeyboard
    CMP #&0D                    ; RETURN (&0D & &DF = &0D) -> Keyboard convenience
    BNE BootWaitKey
BootSelectKeyboard:
    LDA #&00
    BEQ BootStoreControl
BootSelectJoystick:
    LDA #&01
BootStoreControl:
    STA ZP_CONTROL_MODE         ; Saved to &80, copied to &2355 by BASIC line 60
    LDA #&04                    ; OSBYTE &04, X=0: re-enable normal cursor keys
    LDX #&00
    JSR OSBYTE
    ; Show 'PLEASE WAIT' and confine prompt to 1x1 window (matches original $.K line 60)
    LDX #&00
BootVduLoop:
    LDA BootPleaseWaitVdu,X
    JSR OSWRCH
    INX
    CPX #BootPleaseWaitVduEnd-BootPleaseWaitVdu
    BNE BootVduLoop
BootLaunchBasic:
    LDA #&0F                    ; Flush input buffer before queuing OLD + RUN
    LDX #&01
    JSR OSBYTE
    LDA #&0E                    ; Point BBC BASIC PAGE to &0E00
    STA BASIC_PAGE_HI
    LDX #&00
BootQueueLoop:
    LDY BootBasicCmds,X         ; Queue 'O.' + CR + 'RUN' + CR into keyboard buffer
    BEQ BootTrapToBasic
    TXA
    PHA
    LDA #&8A                    ; OSBYTE &8A: insert Y into buffer X (0 = keyboard)
    LDX #&00
    JSR OSBYTE
    PLA
    TAX
    INX
    BNE BootQueueLoop
BootTrapToBasic:
    BRK                         ; Clean BRK (error 0, empty msg) -> BASIC '>' prompt
    EQUB &00, &00               ; BASIC executes queued OLD + RUN immediately

BootPleaseWaitVdu:
    EQUB 28, 0, 24, 39, 19, 12, 10, 10
    EQUS " PLEASE WAIT"
    EQUB 28, 2, 22, 2, 22
BootPleaseWaitVduEnd:

BootBasicCmds:
    EQUS "O."
    EQUB &0D
    EQUS "RUN"
    EQUB &0D, &00
