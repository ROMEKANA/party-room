export const handCards = size => Array.from({length:size},(_,index)=>index+1);

export function pointCards(size) {
  const negativeCount = size / 3;
  return Array.from({length:size},(_,index)=>index-negativeCount+Number(index>=negativeCount));
}
