(function () {
  'use strict';

  window.GIMYO_SAMPLE_DATA = {
    defaultChannels: [
      '돌비공포라디오',
      '기묘한 밤',
      '기묘 이야기(예시)',
      '시험용(자동 재생 확인)'
    ],
    tags: [
      '#기묘한사건',
      '#AI',
      '#폐가',
      '#괴물',
      '#실화',
      '#괴담'
    ],
    videos: [
      {
        id: 'vid-01',
        youtubeId: null,
        madeForKids: false,
        title: '폐가 3층 복도 끝에서 찍힌 정체불명의 그림자 기록',
        channel: '기묘한 밤',
        duration: '14:28',
        tags: ['#폐가', '#기묘한사건', '#실화'],
        youtubeLikes: 1840,
        gimyoPicksBase: 27,
        comments: [
          { text: '04:12 창문 유리에 비친 실루엣이 사람 비율이 아닌 것 같아서 멈춰서 다시 봤습니다.', likeCount: 142 },
          { text: '04:35 발소리 끊긴 직후에 복도 안쪽에서 문 닫히는 소리가 들리네요.', likeCount: 89 },
          { text: '04:51 손전등 흔들릴 때 기둥 뒤에 뭔가가 잠깐 보입니다.', likeCount: 64 },
          { text: '09:18 계단 아래쪽에서 누가 이름 부르는 듯한 소리가 섞여 있어요.', likeCount: 110 },
          { text: '09:44 카메라 초점 나갔다가 돌아올 때 벽면 낙서가 바뀐 것 같습니다.', likeCount: 53 },
          { text: '12:05 마지막에 현관문 잠금장치가 저절로 돌아가는 장면이 계속 남네요.', likeCount: 77 }
        ],
        gimyoComments: [
          { id: 'gc-01-1', text: '3층 복도 끝 유리창 장면이 밤에 보니 꽤 서늘했습니다.', recommendCount: 14, createdAt: '2026-11-20T09:00:00Z' },
          { id: 'gc-01-2', text: '손전등이 흔들릴 때 기둥 뒤 그림자가 제일 기억에 남아요.', recommendCount: 29, createdAt: '2026-11-20T10:15:00Z' },
          { id: 'gc-01-3', text: '벽면 낙서가 바뀌어 보이는 구간을 두 번 돌려봤습니다.', recommendCount: 21, createdAt: '2026-11-20T11:30:00Z' },
          { id: 'gc-01-4', text: '마지막 현관문 잠금장치 장면 때문에 여운이 길게 남네요.', recommendCount: 21, createdAt: '2026-11-21T08:00:00Z' },
          { id: 'gc-01-5', text: '과장된 효과음 없이 담담하게 찍혀서 더 현실감이 있어요.', recommendCount: 9, createdAt: '2026-11-22T14:20:00Z' }
        ]
      },
      {
        id: 'vid-02',
        youtubeId: null,
        madeForKids: false,
        title: 'AI 음성 복원 실험 중 녹음 파일에서 나온 낯선 문장들',
        channel: '기묘 이야기(예시)',
        duration: '11:52',
        tags: ['#AI', '#기묘한사건'],
        youtubeLikes: 1320,
        gimyoPicksBase: 19,
        comments: [
          { text: '02:40 원본 테이프에는 잡음만 있는데 AI가 복원한 문장이 너무 또렷하네요.', likeCount: 95 },
          { text: '06:15 여기서 갑자기 화자 목소리가 두 명으로 겹치기 시작합니다.', likeCount: 134 },
          { text: '06:28 배경 소음을 제거했는데 오히려 뒤에서 속삭이는 소리가 커졌어요.', likeCount: 71 },
          { text: '06:50 자막에 나온 날짜가 실제 녹음 날짜랑 하루 차이 나는 게 기묘합니다.', likeCount: 48 },
          { text: '10:08 마지막 10초 구간은 그래프가 끊겨 있는데 문장이 이어집니다.', likeCount: 83 }
        ],
        gimyoComments: [
          { id: 'gc-02-1', text: '잡음 제거 후 겹쳐 나오는 목소리가 묘하게 섬뜩했어요.', recommendCount: 33, createdAt: '2026-11-19T12:00:00Z' },
          { id: 'gc-02-2', text: '날짜가 하루 어긋나는 지점을 짚어 준 정리가 좋았습니다.', recommendCount: 18, createdAt: '2026-11-19T15:10:00Z' },
          { id: 'gc-02-3', text: '복원 전후 비교가 짧고 명확해서 이해하기 쉬웠어요.', recommendCount: 11, createdAt: '2026-11-20T09:40:00Z' },
          { id: 'gc-02-4', text: '마지막 10초 구간 해석이 여러 가지로 갈릴 것 같습니다.', recommendCount: 25, createdAt: '2026-11-20T18:05:00Z' },
          { id: 'gc-02-5', text: '테이프 원본 출처가 더 궁금해지는 편이네요.', recommendCount: 7, createdAt: '2026-11-21T20:00:00Z' }
        ]
      },
      {
        id: 'vid-03',
        youtubeId: null,
        madeForKids: false,
        title: '안개 낀 국도 휴게소에서 마주친 정체 모를 괴물 목격담',
        channel: '돌비공포라디오',
        duration: '18:05',
        tags: ['#괴물', '#실화', '#괴담'],
        youtubeLikes: 2410,
        gimyoPicksBase: 34,
        comments: [
          { text: '03:10 블랙박스 화면 오른쪽 가드레일 너머로 길쭉한 팔 같은 게 지나갑니다.', likeCount: 188 },
          { text: '07:45 트럭 운전자가 사이드미러 보고 급정거하는 순간이 소름 돋네요.', likeCount: 121 },
          { text: '07:58 헤드라이트 끄고 기다릴 때 차 지붕 쪽에서 긁히는 소리가 납니다.', likeCount: 76 },
          { text: '14:22 경찰 출동 기록에는 야생동물로 남았는데 발자국 크기가 설명이 안 되네요.', likeCount: 92 }
        ],
        gimyoComments: [
          { id: 'gc-03-1', text: '안개 낀 국도 특유의 분위기가 생생하게 전해졌어요.', recommendCount: 16, createdAt: '2026-11-18T11:00:00Z' },
          { id: 'gc-03-2', text: '사이드미러 급정거 장면에서 진짜 깜짝 놀랐습니다.', recommendCount: 31, createdAt: '2026-11-18T13:20:00Z' },
          { id: 'gc-03-3', text: '헤드라이트 끄고 기다리던 시간이 길게 느껴졌어요.', recommendCount: 24, createdAt: '2026-11-19T07:50:00Z' },
          { id: 'gc-03-4', text: '발자국 크기 대조 부분이 제일 기묘하게 남네요.', recommendCount: 19, createdAt: '2026-11-19T16:30:00Z' },
          { id: 'gc-03-5', text: '밤길 운전 전에는 안 보는 편이 좋겠습니다.', recommendCount: 12, createdAt: '2026-11-20T21:10:00Z' }
        ]
      },
      {
        id: 'vid-04',
        youtubeId: null,
        madeForKids: false,
        title: '오래된 요양병원 지하실 지도와 사라진 404호 병실 이야기',
        channel: '기묘한 밤',
        duration: '16:40',
        tags: ['#폐가', '#괴담'],
        youtubeLikes: 980,
        gimyoPicksBase: 12,
        comments: [
          { text: '05:03 설계도에는 벽으로 막혀 있는데 실제 복도에는 문틀 자국이 남아 있어요.', likeCount: 63 },
          { text: '05:49 열화상 화면 구석에 사람 체온 비슷한 덩어리가 잠깐 잡힙니다.', likeCount: 84 },
          { text: '11:30 엘리베이터 표시등이 4층에서 멈춘 채로 문이 안 열리는 장면이 기묘해요.', likeCount: 51 }
        ],
        gimyoComments: [
          { id: 'gc-04-1', text: '설계도와 실제 복도 문틀 자국을 나란히 보여 줘서 몰입됐어요.', recommendCount: 28, createdAt: '2026-11-17T10:00:00Z' },
          { id: 'gc-04-2', text: '열화상 화면 구석 실루엣은 지금 봐도 설명이 어렵네요.', recommendCount: 22, createdAt: '2026-11-17T14:40:00Z' },
          { id: 'gc-04-3', text: '엘리베이터 표시등이 4층에서 멈추는 대목이 인상적이에요.', recommendCount: 17, createdAt: '2026-11-18T09:15:00Z' },
          { id: 'gc-04-4', text: '지하실 구조 설명이 차분해서 끝까지 집중해서 봤습니다.', recommendCount: 17, createdAt: '2026-11-19T08:10:00Z' },
          { id: 'gc-04-5', text: '폐건물 기록 중에서도 자료 조사가 탄탄한 편이네요.', recommendCount: 10, createdAt: '2026-11-20T17:00:00Z' }
        ]
      },
      {
        id: 'vid-05',
        youtubeId: null,
        madeForKids: false,
        title: '[장편] 새벽 2시 막차 이후 텅 빈 터널에서 시작된 실화 모음',
        channel: '돌비공포라디오',
        duration: '58:14',
        tags: ['#실화', '#기묘한사건', '#괴담'],
        youtubeLikes: 4120,
        gimyoPicksBase: 51,
        comments: [
          { text: '04:10 첫 번째 제보자 사연에서 터널 비상전화 벨이 울리는 대목이 인상적입니다.', likeCount: 215 },
          { text: '04:42 안내 방송 목소리가 중간에 끊겼다가 다른 말로 바뀌네요.', likeCount: 129 },
          { text: '19:25 두 번째 사연에서 버스 기사님이 백미러를 일부러 안 보는 이유가 기억에 남습니다.', likeCount: 174 },
          { text: '19:50 뒷좌석 승객이 내리지 않고 계속 앉아 있던 구간이 19분대입니다.', likeCount: 98 },
          { text: '38:04 세 번째 사연의 CCTV 시간대가 12분 동안 건너뛰는 부분이 핵심이네요.', likeCount: 143 },
          { text: '52:18 마지막 후일담에서 같은 터널을 지난 다른 목격자 제보가 이어집니다.', likeCount: 86 }
        ],
        gimyoComments: [
          { id: 'gc-05-1', text: '터널 비상전화 사연부터 흐름이 매끄러워 시간 가는 줄 몰랐어요.', recommendCount: 35, createdAt: '2026-11-15T19:00:00Z' },
          { id: 'gc-05-2', text: '두 번째 사연의 백미러 대목이 제일 오래 기억에 남았습니다.', recommendCount: 27, createdAt: '2026-11-16T08:30:00Z' },
          { id: 'gc-05-3', text: 'CCTV 12분 공백 정리가 깔끔해서 이해가 잘 됐어요.', recommendCount: 20, createdAt: '2026-11-16T12:10:00Z' },
          { id: 'gc-05-4', text: '마지막 후일담이 앞 사연과 연결되는 구성이 좋았습니다.', recommendCount: 15, createdAt: '2026-11-17T21:45:00Z' },
          { id: 'gc-05-5', text: '긴 분량인데도 늘어지는 구간 없이 차분하게 볼 수 있었어요.', recommendCount: 8, createdAt: '2026-11-18T22:00:00Z' }
        ]
      },
      {
        id: 'vid-06',
        youtubeId: null,
        madeForKids: false,
        title: '[장편] 딥페이크와 AI 영상 속에서 반복 발견된 낯선 인물 추적기',
        channel: '기묘 이야기(예시)',
        duration: '46:30',
        tags: ['#AI', '#기묘한사건'],
        youtubeLikes: 1650,
        gimyoPicksBase: 22,
        comments: [
          { text: '08:12 서로 다른 모델로 만든 영상 세 편 배경에 똑같은 간판이 등장합니다.', likeCount: 109 },
          { text: '08:40 확대해 보면 창문 안쪽 인물이 매번 같은 방향을 바라보고 있어요.', likeCount: 87 },
          { text: '21:05 학습 데이터셋 출처를 역추적하다가 삭제된 포럼 글을 찾는 장면입니다.', likeCount: 66 },
          { text: '34:16 원본 사진 촬영 장소가 지도에서 사라진 마을이라는 내용이 나오네요.', likeCount: 94 }
        ],
        gimyoComments: [
          { id: 'gc-06-1', text: '서로 다른 생성 영상에 같은 간판이 겹치는 장면이 기묘했어요.', recommendCount: 26, createdAt: '2026-11-16T10:00:00Z' },
          { id: 'gc-06-2', text: '삭제된 포럼 글을 역추적하는 과정이 다큐처럼 탄탄합니다.', recommendCount: 19, createdAt: '2026-11-16T15:20:00Z' },
          { id: 'gc-06-3', text: '창문 안쪽 인물 확대 비교가 소름 돋았어요.', recommendCount: 23, createdAt: '2026-11-17T11:10:00Z' },
          { id: 'gc-06-4', text: '지도에서 사라진 마을 이야기가 뒷부분에서 딱 이어지네요.', recommendCount: 14, createdAt: '2026-11-18T14:00:00Z' },
          { id: 'gc-06-5', text: 'AI 미스터리 주제로는 꽤 신선한 접근이었습니다.', recommendCount: 9, createdAt: '2026-11-19T18:30:00Z' }
        ]
      },
      {
        id: 'vid-07',
        youtubeId: null,
        madeForKids: false,
        title: '[장편] 산속 폐교 숙직실에 남겨진 일지 7일간의 기록',
        channel: '기묘한 밤',
        duration: '1:04:20',
        tags: ['#폐가', '#괴물', '#괴담'],
        youtubeLikes: 2890,
        gimyoPicksBase: 40,
        comments: [
          { text: '06:15 1일차 일지에 적힌 운동장 발자국 묘사가 꽤 구체적입니다.', likeCount: 132 },
          { text: '18:40 3일차부터 필체가 급하게 흐트러지기 시작해요.', likeCount: 164 },
          { text: '18:55 창문 밖에서 유리창을 세 번씩 두드리는 시간대가 매일 같았다고 합니다.', likeCount: 118 },
          { text: '41:10 5일차 기록에 나오는 지하 보일러실 구조가 앞선 증언과 맞물립니다.', likeCount: 79 },
          { text: '59:02 마지막 페이지 여백에 적힌 짧은 문장이 여운이 기네요.', likeCount: 105 }
        ],
        gimyoComments: [
          { id: 'gc-07-1', text: '3일차부터 필체가 변하는 디테일이 인상 깊었어요.', recommendCount: 30, createdAt: '2026-11-14T09:00:00Z' },
          { id: 'gc-07-2', text: '매일 같은 시각에 창문 두드리는 대목이 제일 긴장됐습니다.', recommendCount: 24, createdAt: '2026-11-14T16:00:00Z' },
          { id: 'gc-07-3', text: '지하 보일러실 구조 설명에서 앞선 증언이 떠올랐어요.', recommendCount: 18, createdAt: '2026-11-15T11:30:00Z' },
          { id: 'gc-07-4', text: '마지막 페이지 여백 문장이 계속 머릿속에 맴도네요.', recommendCount: 16, createdAt: '2026-11-16T20:15:00Z' },
          { id: 'gc-07-5', text: '일지 형식으로 풀어서 1시간이 금방 지나갔습니다.', recommendCount: 11, createdAt: '2026-11-17T22:00:00Z' }
        ]
      },
      {
        id: 'vid-08',
        youtubeId: null,
        madeForKids: false,
        title: '[장편] 바다 안개 낀 폐등대 근무 교대 날 벌어진 미제 사건 정리',
        channel: '돌비공포라디오',
        duration: '42:15',
        tags: ['#실화', '#기묘한사건'],
        youtubeLikes: 3250,
        gimyoPicksBase: 37,
        comments: [
          { text: '05:20 마지막 무전 기록에 잡힌 배경 소리가 파도 소리가 아닌 것 같습니다.', likeCount: 158 },
          { text: '05:48 교대 선박이 접안했을 때 식탁 위 찻잔이 아직 따뜻했다는 대목이 기묘해요.', likeCount: 112 },
          { text: '24:10 등대 일지 마지막 장에 같은 날짜가 두 번 적혀 있습니다.', likeCount: 88 },
          { text: '36:40 수색 보고서에서 누락된 구명보트 사진이 여기서 공개됩니다.', likeCount: 126 }
        ],
        gimyoComments: [
          { id: 'gc-08-1', text: '식탁 위 따뜻한 찻잔 묘사가 클래식하면서도 오싹했어요.', recommendCount: 32, createdAt: '2026-11-13T10:00:00Z' },
          { id: 'gc-08-2', text: '등대 일지 같은 날짜 중복 기록 부분이 미스터리합니다.', recommendCount: 23, createdAt: '2026-11-13T18:20:00Z' },
          { id: 'gc-08-3', text: '누락된 구명보트 사진 정리가 깔끔해서 집중이 잘 됐어요.', recommendCount: 19, createdAt: '2026-11-14T12:10:00Z' },
          { id: 'gc-08-4', text: '마지막 무전 배경 소리가 자꾸 신경 쓰이네요.', recommendCount: 14, createdAt: '2026-11-15T09:40:00Z' },
          { id: 'gc-08-5', text: '바다 미제 사건 중 손꼽히게 차분한 정리였어요.', recommendCount: 8, createdAt: '2026-11-16T19:00:00Z' }
        ]
      },
      {
        id: 'vid-09',
        youtubeId: null,
        madeForKids: false,
        title: '심야 지하철 종착역 청소반이 기록한 분실물 보관함의 이상한 쪽지',
        channel: '기묘한 밤',
        duration: '13:10',
        tags: ['#괴담', '#실화'],
        youtubeLikes: 1150,
        gimyoPicksBase: 16,
        comments: [
          { text: '어릴 때 탔던 막차 풍경이 떠올라서 끝까지 숨죽이며 봤습니다.', likeCount: 19 },
          { text: '분실물 대장에 같은 우산이 세 해 연속으로 등록됐다는 부분이 제일 소름 돋았어요.', likeCount: 245 },
          { text: '종착역 불 꺼질 때 플랫폼 안내판 글자가 잠깐 번지는 연출이 묘하게 현실적이네요.', likeCount: 64 },
          { text: '마지막 쪽지 문장을 다시 읽어 보니 첫 번째 사연의 역 이름이랑 이어지는 것 같습니다.', likeCount: 182 }
        ],
        gimyoComments: [
          { id: 'gc-09-1', text: '같은 우산이 세 해 연속 분실물로 들어왔다는 설정이 기묘해요.', recommendCount: 27, createdAt: '2026-11-19T10:00:00Z' },
          { id: 'gc-09-2', text: '종착역 불 꺼지는 순간 분위기가 진짜 현실적이었습니다.', recommendCount: 20, createdAt: '2026-11-19T14:00:00Z' },
          { id: 'gc-09-3', text: '마지막 쪽지 문장이 앞 사연 역 이름이랑 이어지네요.', recommendCount: 16, createdAt: '2026-11-20T09:00:00Z' },
          { id: 'gc-09-4', text: '일상적인 공간 이야기라 오히려 더 서늘하게 다가왔어요.', recommendCount: 11, createdAt: '2026-11-21T11:30:00Z' },
          { id: 'gc-09-5', text: '짧은 분량 안에 기승전결이 깔끔하게 정리돼 있습니다.', recommendCount: 6, createdAt: '2026-11-22T15:00:00Z' }
        ]
      },
      {
        id: 'vid-test-short',
        youtubeId: 'jNQXAC9IVRw',
        madeForKids: false,
        title: '[시험용] 짧은 영상 자동 재생 확인 (약 19초)',
        channel: '시험용(자동 재생 확인)',
        duration: '00:19',
        tags: ['#기묘한사건'],
        youtubeLikes: 120,
        gimyoPicksBase: 6,
        comments: [
          { text: '00:05 짧은 시험용 영상의 시각 이동 확인용 샘플 댓글입니다.', likeCount: 24 },
          { text: '00:14 영상 끝부분에서 다음 영상 자동 전환을 확인해 보세요.', likeCount: 18 }
        ],
        gimyoComments: [
          { id: 'gc-ts-1', text: '19초 길이라 자동 다음 재생 확인하기 편합니다.', recommendCount: 15, createdAt: '2026-11-20T08:00:00Z' },
          { id: 'gc-ts-2', text: '플레이어 임베드 테스트용으로 잘 열리는지 확인해 봤어요.', recommendCount: 11, createdAt: '2026-11-20T09:00:00Z' },
          { id: 'gc-ts-3', text: '시각 이동 링크 동작까지 같이 점검하기 좋습니다.', recommendCount: 8, createdAt: '2026-11-20T10:00:00Z' },
          { id: 'gc-ts-4', text: '보관함 첫 번째에 넣어 두고 시험해 보기 좋네요.', recommendCount: 5, createdAt: '2026-11-21T10:00:00Z' },
          { id: 'gc-ts-5', text: '샘플 댓글 노출 개수 확인용 문장입니다.', recommendCount: 3, createdAt: '2026-11-22T10:00:00Z' }
        ]
      },
      {
        id: 'vid-test-long',
        youtubeId: 'aqz-KE-bpKQ',
        madeForKids: false,
        title: '[시험용] 이어서 재생되는 긴 영상 확인',
        channel: '시험용(자동 재생 확인)',
        duration: '10:34',
        tags: ['#기묘한사건'],
        youtubeLikes: 210,
        gimyoPicksBase: 9,
        comments: [
          { text: '00:25 자동 다음 전환 후 이어서 재생되는 시험용 영상입니다.', likeCount: 31 },
          { text: '01:10 상세 화면에서 시각 링크를 누르면 해당 지점으로 이동합니다.', likeCount: 15 }
        ],
        gimyoComments: [
          { id: 'gc-tl-1', text: '짧은 영상 뒤 두 번째 항목으로 두기 적당한 길이네요.', recommendCount: 17, createdAt: '2026-11-20T08:30:00Z' },
          { id: 'gc-tl-2', text: '다음 영상 전환 후 마지막 항목에서 멈추는지 확인했습니다.', recommendCount: 12, createdAt: '2026-11-20T09:30:00Z' },
          { id: 'gc-tl-3', text: '유튜브에서 보기 링크가 영상 주소로 연결되는지 점검했어요.', recommendCount: 9, createdAt: '2026-11-20T11:30:00Z' },
          { id: 'gc-tl-4', text: '화면 절반 초과 노출 조건 테스트에 활용했습니다.', recommendCount: 6, createdAt: '2026-11-21T12:00:00Z' },
          { id: 'gc-tl-5', text: '시험용 샘플 댓글 표시를 확인하는 문장입니다.', recommendCount: 4, createdAt: '2026-11-22T12:00:00Z' }
        ]
      },
      {
        id: 'vid-kids-true',
        youtubeId: null,
        madeForKids: true,
        title: '[숨김 검증용] 어린이용으로 표시된 동화 영상',
        channel: '기묘 이야기(예시)',
        duration: '08:10',
        tags: ['#기묘한사건'],
        youtubeLikes: 300,
        gimyoPicksBase: 5,
        comments: [
          { text: '01:20 화면에 보이면 안 되는 테스트 댓글입니다.', likeCount: 10 }
        ],
        gimyoComments: []
      },
      {
        id: 'vid-kids-null',
        youtubeId: null,
        madeForKids: null,
        title: '[숨김 검증용] 어린이용 여부 미확인 영상',
        channel: '기묘한 밤',
        duration: '09:40',
        tags: ['#괴담'],
        youtubeLikes: 250,
        gimyoPicksBase: 4,
        comments: [
          { text: '02:15 화면에 보이면 안 되는 미확인 테스트 댓글입니다.', likeCount: 8 }
        ],
        gimyoComments: []
      }
    ]
  };
})();
